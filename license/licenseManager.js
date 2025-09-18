const { BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const config = require('./config');

// Import modular services
const ApiService = require('./modules/apiService');
const HardwareService = require('./modules/hardwareService');
const StorageService = require('./modules/storageService');
const GameModeService = require('./modules/gameModeService');
const EventService = require('./modules/eventService');
const LicenseValidator = require('./modules/licenseValidator');
const UpdateService = require('./modules/updateService');

/**
 * Main license manager
 */
class LicenseManager {
  constructor(options = {}) {
    this.mainWindow = null;
    this.options = {
      licenseServerUrl: config.server.licenseValidation,
      activationServerUrl: config.server.licenseActivation,
      ...options
    };

    // Initialize services
    this.initializeServices();
    
    // Initialize IPC event listeners
    this.initIPCListeners();
    
    this._log('License manager initialized');
  }

  /**
   * Log with service name prefix
   * @private
   * @param {string} message - Message to log
   */
  _log(message) {
    console.log(`[licenseManager] ${message}`);
  }

  /**
   * Error log with service name prefix
   * @private
   * @param {string} message - Error message to log
   * @param {Error} error - Optional error object
   */
  _logError(message, error) {
    if (error) {
      console.error(`[licenseManager] ${message}`, error);
    } else {
      console.error(`[licenseManager] ${message}`);
    }
  }

  /**
   * Initialize modular services
   */
  initializeServices() {
    // Storage service
    this.storageService = new StorageService();
    
    // Retrieve stored data
    const { licenseKey, hardwareId, licenseStatus } = this.storageService.getLicenseData();
    this.licenseKey = licenseKey;
    this.hardwareId = hardwareId;
    this.licenseStatus = licenseStatus;
    
    // Hardware identification service
    this.hardwareService = new HardwareService();
    
    // Event service
    this.eventService = new EventService(this.mainWindow);
    
    // API service
    this.apiService = new ApiService(this.options);
    
    // License validation service
    this.licenseValidator = new LicenseValidator(this.apiService, this.eventService);
    
    // Game mode management service
    this.gameModeService = new GameModeService(() => this.licenseStatus);

    // Update management service
    this.updateService = new UpdateService();
    
    this._log('Services initialized');
  }

  /**
   * Display the license verification window
   * @returns {Promise<Object>} - Verification result
   */
  async showLicenseWindow() {
    this._log('Opening license verification window');
    
    if (this.mainWindow) {
      this._log('Closing existing window');
      this.mainWindow.close();
      this.mainWindow = null;
    }
    
    // Variable to track if user explicitly validated the license
    let userValidated = false;
    
    // Temporarily reset license status for this verification
    const savedLicenseStatus = this.licenseStatus;
    this.licenseStatus = null;
    
    this._log('Creating verification window');
    
    // Get window configuration
    const windowConfig = { 
      ...config.licenseWindow,
      webPreferences: {
        ...config.licenseWindow.webPreferences,
        preload: config.paths.licensePreload
      },
      icon: config.paths.appIcon
    };
    
    this.mainWindow = new BrowserWindow(windowConfig);

    // Update event service with new window
    this.eventService.setMainWindow(this.mainWindow);

    await this.mainWindow.loadFile(config.paths.licenseView);
    this._log('License window loaded');

    this.mainWindow.once('ready-to-show', () => {
      this.mainWindow.show();
      this._log('License window displayed');
    });

    // Create default result object for failures
    const defaultResult = { 
      valid: false, 
      error: config.constants.licenseNotValidError 
    };

    return new Promise((resolve) => {
      // Users must explicitly validate their license
      ipcMain.once('license-validated', () => {
        this._log('License validated by user, opening BotLobby');
        // Mark as validated by user
        userValidated = true;
        
        // Use new modular system
        try {
            const botLobby = require('../botlobby/modules'); // Adjust path if necessary
            const coordinator = botLobby.getBotLobbyCoordinator();

            if (coordinator) {
                 this._log('Coordinator found, creating BotLobby config window.');
                coordinator.createBotLobbyWindow(); // No longer pass parentWindow directly here
            } else {
                 this._log('BotLobby Coordinator instance not found. Ensure it was initialized.');
                // Handle error, maybe display a message to user
                 dialog.showErrorBox('Error', 'Unable to launch BotLobby. The coordinator was not initialized.');
                // Reject promise or return error?
                 // For now, just close the license window
            }
        } catch (error) {
             this._logError('Failed to load or use BotLobbyCoordinator', error);
             dialog.showErrorBox('Critical Error', 'Unable to load BotLobby module. Check logs.');
             // Reject promise or quit?
        }
        
        if (this.mainWindow) {
          this.mainWindow.close();
          this.mainWindow = null;
        }
        
        // Resolve with current license status (may be updated by validation)
        // Need to ensure this.licenseStatus is the post-validation status.
        // Validation/activation logic updates this.licenseStatus.
        resolve(this.licenseStatus); 
      });
      
      this.mainWindow.on('closed', () => {
        this.mainWindow = null;
        
        // If user didn't explicitly validate
        if (!userValidated) {
          // Reset license status and return invalid object
          this.licenseStatus = null;
          this._log('Window closed without user validation, application not launched');
          resolve(defaultResult);
        } else {
          // User validated, keep new status
          this._log('Window closed after user validation, continuing application');
          resolve(this.licenseStatus);
        }
      });
    });
  }

  /**
   * Initialize IPC event listeners
   */
  initIPCListeners() {
    this._log('Initializing IPC event listeners');
    
    // Add handler for language change
    ipcMain.handle('change-language', async (event, language) => {
      this._log(`Language change requested: ${language}`);
      try {
        // Update language in update service
        if (this.updateService) {
          await this.updateService.setLanguage(language);
        }
        return { success: true, language };
      } catch (error) {
        this._logError(`Error changing language: ${language}`, error);
        return { success: false, error: error.message };
      }
    });

    ipcMain.handle('validate-license', async (event, licenseKey) => {
      this._log(`License validation request received: ${licenseKey.substring(0, 4)}...`);
      const hardwareId = this.hardwareId || await this.getHardwareId();
      this.licenseKey = licenseKey;
      
      // Save license key
      this.storageService.saveLicenseKey(licenseKey);
      
      // Check if first use or subsequent use
      let licenseResult;
      if (!this.licenseStatus || !this.licenseStatus.valid) {
        this._log('First use or invalid license, activating');
        licenseResult = await this.activateLicense(licenseKey, hardwareId);
      } else {
        this._log('License already activated, validating');
        licenseResult = await this.validateLicense(licenseKey, hardwareId);
      }
      
      return licenseResult;
    });

    ipcMain.handle('get-license-status', () => {
      this._log('License status request received');
      return this.licenseStatus;
    });

    ipcMain.handle('get-saved-license', () => {
      this._log('Saved license request received');
      return this.licenseKey;
    });

    ipcMain.handle('get-hardware-id', async () => {
      this._log('Hardware ID request received');
      return this.hardwareId || await this.getHardwareId();
    });

    ipcMain.handle('get-activation-date', () => {
      this._log('Activation date request received');
      return this.licenseStatus ? this.licenseStatus.activationDate : null;
    });
    
    // Handlers for game modes
    ipcMain.handle('is-game-mode-available', (event, mode) => {
      this._log(`Checking game mode availability: ${mode}`);
      return this.gameModeService.isGameModeAvailable(mode);
    });
    
    ipcMain.handle('get-available-game-modes', () => {
      this._log('Available game modes request received');
      return this.gameModeService.getAvailableGameModes();
    });

    // Handler for updates - Using UpdateService
    ipcMain.handle('check-for-updates', async () => {
      try {
        this._log('Update check request received');
        return await this.updateService.checkForUpdates(false, false);
      } catch (error) {
        this._logError('Error checking for updates:', error);
        throw error;
      }
    });

    ipcMain.handle('get-version-history', async (event, limit = 5) => {
      try {
        this._log('Version history retrieval request received');
        return await this.updateService.getVersionHistory(limit);
      } catch (error) {
        this._logError('Error retrieving version history:', error);
        return { 
          success: false, 
          message: `Error: ${error.message}`,
          versions: [],
          currentVersion: require('electron').app.getVersion()
        };
      }
    });

    ipcMain.handle('download-update', async (event, updateInfo) => {
      try {
        this._log('Update download request received');
        return await this.updateService.downloadUpdate(updateInfo);
      } catch (error) {
        this._logError('Error downloading update:', error);
        throw error;
      }
    });

    ipcMain.handle('clear-license', () => {
      this._log('License data clear request received');
      this.licenseKey = null;
      this.licenseStatus = null;
      this.storageService.clearLicenseData();
      return true;
    });
    
    ipcMain.handle('open-external-link', async (event, url) => {
      try {
        this._log(`Opening external link: ${url}`);
        const { shell } = require('electron');
        await shell.openExternal(url);
        return true;
      } catch (error) {
        this._logError('Error opening external link:', error);
        return false;
      }
    });

    ipcMain.on('quit-app', () => {
      this._log('Quit application request received');
      require('electron').app.quit();
    });
  }

  /**
   * Retrieve or generate hardware identifier
   * @returns {Promise<string>} - Hardware identifier
   */
  async getHardwareId() {
    if (this.hardwareId) {
      this._log(`Using existing hardware ID: ${this.hardwareId.substring(0, 8)}...`);
      return this.hardwareId;
    }
    
    this._log('Generating new hardware ID');
    this.hardwareId = await this.hardwareService.generateHardwareId();
    this.storageService.saveHardwareId(this.hardwareId);
    
    return this.hardwareId;
  }

  /**
   * Activate a license
   * @param {string} licenseKey - License key to activate
   * @param {string} hardwareId - Hardware ID
   * @returns {Promise<Object>} - License status
   */
  async activateLicense(licenseKey, hardwareId) {
    this._log(`Activating license: ${licenseKey.substring(0, 4)}...`);
    const licenseStatus = await this.licenseValidator.activateLicense(
        licenseKey,
        hardwareId,
      this.licenseStatus
    );
    
    this.licenseStatus = licenseStatus;
    this.storageService.saveLicenseStatus(licenseStatus);
    
    const status = licenseStatus.valid ? 'successful' : 'failed';
    this._log(`License activation ${status}`);
    
    return licenseStatus;
  }

  /**
   * Validate an existing license
   * @param {string} licenseKey - License key to validate
   * @param {string} hardwareId - Hardware ID
   * @returns {Promise<Object>} - License status
   */
  async validateLicense(licenseKey, hardwareId) {
    this._log(`Validating license: ${licenseKey.substring(0, 4)}...`);
    const licenseStatus = await this.licenseValidator.validateLicense(licenseKey, hardwareId);
    
    this.licenseStatus = licenseStatus;
    this.storageService.saveLicenseStatus(licenseStatus);
    
    const status = licenseStatus.valid ? 'successful' : 'failed';
    this._log(`License validation ${status}`);
    
    return licenseStatus;
  }
}

module.exports = LicenseManager; 