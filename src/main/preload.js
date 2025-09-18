const { contextBridge, ipcRenderer } = require('electron');

// Expose protected APIs for all application functionality
contextBridge.exposeInMainWorld('electronAPI', {
  // API for selection window
  startSession: (config) => ipcRenderer.send('start-session', config),
  
  // API for main window and views
  onUpdateViewCount: (callback) => ipcRenderer.on('update-view-count', callback),
  notifyScroll: (scrollPos) => ipcRenderer.send('sync-scroll', scrollPos),
  
  // API for key simulation macro
  toggleMacro: (enabled) => ipcRenderer.send('toggle-macro', enabled),
  onMacroStatusChange: (callback) => ipcRenderer.on('macro-status-change', callback),
  
  // API for scrolling system
  sendScrollPosition: (position) => ipcRenderer.send('container-scrolled', position),
  sendWheelScroll: (delta) => ipcRenderer.send('wheel-scrolled', delta),
  sendKeyboardScroll: (data) => ipcRenderer.send('keyboard-scroll', data),
  onSetContainerSize: (callback) => ipcRenderer.on('set-container-size', (event, data) => callback(data)),
  
  // API to open synchronization panel
  openSyncPanel: () => ipcRenderer.send('open-sync-panel'),
  
  // API to send bitrate settings
  sendBitrateSettings: (settings) => ipcRenderer.send('update-bitrate-settings', settings),
  
  // API to reload all views
  reloadAllViews: () => ipcRenderer.send('reload-all-views'),
  
  // API to get current settings
  getCurrentSettings: (callback) => {
    ipcRenderer.once('current-settings', (event, settings) => callback(settings));
    ipcRenderer.send('get-current-settings');
  },
  
  // API to close current window
  closeWindow: () => ipcRenderer.send('close-current-window')
}); 