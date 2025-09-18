const { BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const axios = require("axios");
const Store = require("electron-store");
const si = require("systeminformation");
const { v4: uuidv4 } = require("uuid");
const crypto = require("crypto");

class LicenseManager {
  constructor(options = {}) {
    this.mainWindow = null;
    this.options = {
      licenseServerUrl: "XXXXXXXX",
      activationServerUrl: "XXXXXXXX",
      encryptionKey: "XXXXXXXXXX",
      ...options,
    };

    // Configuration for persistent storage
    this.store = new Store({
      encryptionKey: this.options.encryptionKey,
      schema: {
        licenseKey: {
          type: "string",
        },
        hardwareId: {
          type: "string",
        },
        licenseStatus: {
          type: "object",
        },
      },
    });

    // Initialize IPC listeners
    this.initIPCListeners();
  }

  // Initialize license window
  async showLicenseWindow() {
    // If window already exists, close it
    if (this.mainWindow) {
      this.mainWindow.close();
      this.mainWindow = null;
    }

    // Create window
    this.mainWindow = new BrowserWindow({
      width: 800,
      height: 800,
      show: false, // Don't show immediately
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, "licensePreload.js"),
      },
      icon: path.join(__dirname, "../../assets/icon.ico"),
    });

    // Load HTML file
    await this.mainWindow.loadFile(path.join(__dirname, "licenseView.html"));

    // Show window once loaded
    this.mainWindow.once("ready-to-show", () => {
      this.mainWindow.show();
    });

    // Disable menu for production
    // this.mainWindow.setMenu(null);

    // Open DevTools in development
    if (process.env.NODE_ENV === "development") {
      this.mainWindow.webContents.openDevTools();
    }

    return new Promise((resolve) => {
      // Listen for license validated event
      ipcMain.once("license-validated", () => {
        console.log("License validated, closing verification window");
        const licenseStatus = this.store.get("licenseStatus");

        if (this.mainWindow) {
          this.mainWindow.close();
          this.mainWindow = null;
        }

        resolve(licenseStatus);
      });

      // Ensure resolution is called even if window is closed manually
      this.mainWindow.on("closed", () => {
        // Clean up reference
        if (this.mainWindow) {
          this.mainWindow = null;
        }

        // If license-validated event hasn't been triggered, resolve anyway
        // This will allow the application to continue even if user closes the window
        const licenseStatus = this.store.get("licenseStatus");
        resolve(licenseStatus);
      });
    });
  }

  // Initialize IPC listeners
  initIPCListeners() {
    ipcMain.handle("validate-license", async (event, licenseKey) => {
      const hardwareId =
        this.store.get("hardwareId") || (await this.generateHardwareId());
      this.store.set("licenseKey", licenseKey);

      // Check if this is first use
      const existingLicenseStatus = this.store.get("licenseStatus");

      if (!existingLicenseStatus || !existingLicenseStatus.valid) {
        // First use - activate license
        return this.activateLicense(licenseKey, hardwareId);
      } else {
        // Subsequent use - validate license
        return this.validateLicense(licenseKey, hardwareId);
      }
    });

    ipcMain.handle("get-license-status", () => {
      return this.store.get("licenseStatus");
    });

    ipcMain.handle("get-saved-license", () => {
      return this.store.get("licenseKey");
    });

    ipcMain.handle("get-hardware-id", async () => {
      return this.store.get("hardwareId") || (await this.generateHardwareId());
    });

    ipcMain.handle("get-activation-date", () => {
      const licenseStatus = this.store.get("licenseStatus");
      return licenseStatus ? licenseStatus.activationDate : null;
    });

    ipcMain.handle("clear-license", () => {
      this.store.delete("licenseKey");
      this.store.delete("licenseStatus");
      return true;
    });
  }

  // Generate unique hardware ID
  async generateHardwareId() {
    try {
      // Get hardware information
      const [cpu, system, uuid, disk] = await Promise.all([
        si.cpu(),
        si.system(),
        si.uuid(),
        si.diskLayout(),
      ]);

      // Create unique fingerprint based on hardware
      const hardwareInfo = JSON.stringify({
        cpuId:
          cpu.manufacturer + cpu.brand + cpu.family + cpu.model + cpu.stepping,
        systemId: system.manufacturer + system.model + system.serial,
        diskId: disk.length > 0 ? disk[0].serialNum : "",
        uuid: uuid.os,
      });

      // Create hash of this information
      const hardwareId = crypto
        .createHash("sha256")
        .update(hardwareInfo)
        .digest("hex");

      // Save hardware ID
      this.store.set("hardwareId", hardwareId);
      return hardwareId;
    } catch (error) {
      console.error("Error generating hardware ID:", error);
      // In case of failure, generate random UUID
      const fallbackId = uuidv4();
      this.store.set("hardwareId", fallbackId);
      return fallbackId;
    }
  }

  // Activate license (first use)
  async activateLicense(licenseKey, hardwareId) {
    try {
      if (this.mainWindow) {
        this.mainWindow.webContents.send("license-checking");
      }

      // Check if key has already been activated locally
      const existingLicenseStatus = this.store.get("licenseStatus");
      if (existingLicenseStatus && existingLicenseStatus.valid) {
        console.log(
          "License already activated, using standard validation"
        );
        // If already activated, just validate
        return this.validateLicense(licenseKey, hardwareId);
      }

      // First activation - call to server
      const response = await axios.post(
        this.options.activationServerUrl,
        {
          licenseKey,
          hardwareId,
        },
        {
          headers: {
            "Content-Type": "application/json",
          },
          timeout: 10000,
          httpsAgent: new (require("https").Agent)({
            rejectUnauthorized: false,
          }),
        }
      );

      const result = response.data;

      if (result.valid) {
        // Store license information with activation date provided by server
        this.store.set("licenseStatus", {
          valid: result.valid,
          expiration: result.expiration,
          clientId: result.clientId,
          clientName: result.clientName,
          activationDate: result.activationDate,
          timestamp: new Date().toISOString(),
        });

        // Send result to interface
        if (this.mainWindow) {
          this.mainWindow.webContents.send("license-result", result);
        }

        return result.valid;
      } else {
        // Send error to interface
        if (this.mainWindow) {
          this.mainWindow.webContents.send(
            "license-error",
            result.message || "Unable to activate license"
          );
        }
        return false;
      }
    } catch (error) {
      console.error("License activation error:", error);

      const errorMessage = error.response
        ? error.response.data.message || "Activation error"
        : "Unable to contact license server";

      // Send error to interface
      if (this.mainWindow) {
        this.mainWindow.webContents.send("license-error", errorMessage);
      }

      return false;
    }
  }

  // Validate license with server
  async validateLicense(licenseKey, hardwareId) {
    try {
      if (this.mainWindow) {
        this.mainWindow.webContents.send("license-checking");
      }

      const response = await axios.post(
        this.options.licenseServerUrl,
        {
          licenseKey,
          hardwareId,
        },
        {
          headers: {
            "Content-Type": "application/json",
          },
          timeout: 10000,
          httpsAgent: new (require("https").Agent)({
            rejectUnauthorized: false,
          }),
        }
      );

      const result = response.data;

      // Store license information received from server, including activation date
      this.store.set("licenseStatus", {
        valid: result.valid,
        expiration: result.expiration,
        clientId: result.clientId,
        clientName: result.clientName,
        activationDate: result.activationDate,
        timestamp: new Date().toISOString(),
      });

      // Send result to interface
      if (this.mainWindow) {
        this.mainWindow.webContents.send("license-result", result);
      }

      return result.valid;
    } catch (error) {
      console.error("License validation error:", error);

      const errorMessage = error.response
        ? error.response.data.message || "Validation error"
        : "Unable to contact license server";

      // Send error to interface
      if (this.mainWindow) {
        this.mainWindow.webContents.send("license-error", errorMessage);
      }

      return false;
    }
  }

  // Check if existing valid license exists
  checkExistingLicense() {
    const licenseStatus = this.store.get("licenseStatus");
    const licenseKey = this.store.get("licenseKey");

    if (!licenseStatus || !licenseKey || !licenseStatus.valid) {
      return null;
    }

    // Check if license is not expired
    const now = new Date();
    const expiration = new Date(licenseStatus.expiration);

    if (now > expiration) {
      return null;
    }

    return licenseStatus;
  }
}

module.exports = LicenseManager;
