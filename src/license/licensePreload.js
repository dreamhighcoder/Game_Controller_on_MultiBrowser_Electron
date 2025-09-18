const { contextBridge, ipcRenderer } = require('electron');

// Expose secure APIs to renderer process
contextBridge.exposeInMainWorld('licenseAPI', {
  // License validation
  validateLicense: (licenseKey) => ipcRenderer.invoke('validate-license', licenseKey),
  
  // Get saved license status
  getLicenseStatus: () => ipcRenderer.invoke('get-license-status'),
  
  // Get saved license key
  getSavedLicense: () => ipcRenderer.invoke('get-saved-license'),
  
  // Get hardware ID
  getHardwareId: () => ipcRenderer.invoke('get-hardware-id'),
  
  // Get activation date
  getActivationDate: () => ipcRenderer.invoke('get-activation-date'),
  
  // Clear license information
  clearLicense: () => ipcRenderer.invoke('clear-license'),
  
  // Signal that user has validated license and wants to continue
  signalLicenseValidated: () => ipcRenderer.send('license-validated'),
  
  // Event listeners
  onLicenseResult: (callback) => {
    ipcRenderer.on('license-result', (_, result) => callback(result));
    return () => ipcRenderer.removeListener('license-result', callback);
  },
  
  onLicenseChecking: (callback) => {
    ipcRenderer.on('license-checking', callback);
    return () => ipcRenderer.removeListener('license-checking', callback);
  },
  
  onLicenseError: (callback) => {
    ipcRenderer.on('license-error', (_, error) => callback(error));
    return () => ipcRenderer.removeListener('license-error', callback);
  }
}); 