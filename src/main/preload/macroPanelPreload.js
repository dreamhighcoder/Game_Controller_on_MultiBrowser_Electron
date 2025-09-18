const { contextBridge, ipcRenderer } = require('electron');

// Expose secure APIs to interact with main process
contextBridge.exposeInMainWorld('macroAPI', {
  // Get available macros for a specific game mode
  requestMacros: (gameMode) => {
    ipcRenderer.send('request-macros', gameMode);
  },
  
  // Listen for updates of available macros
  onMacrosLoaded: (callback) => {
    ipcRenderer.on('macros-loaded', (_, data) => {
      callback(data);
    });
  },
  
  // Execute a macro
  executeMacro: (macroId, gameMode) => {
    ipcRenderer.send('execute-macro', { macroId, gameMode });
  },
  
  // Listen for macro status updates
  onMacroStatus: (callback) => {
    ipcRenderer.on('macro-status', (_, data) => {
      callback(data);
    });
  },

  // Enhanced Anti-AFK System APIs (FIXED: Made async to prevent UI blocking)
  startAntiAfk: async (config) => {
    return await ipcRenderer.invoke('start-anti-afk', config);
  },

  stopAntiAfk: () => {
    ipcRenderer.send('stop-anti-afk');
  },

  configureAntiAfk: (config) => {
    ipcRenderer.send('configure-anti-afk', config);
  },

  getAntiAfkStatus: async () => {
    return await ipcRenderer.invoke('get-anti-afk-status');
  },

  // Listen for Anti-AFK status updates
  onAntiAfkStatus: (callback) => {
    ipcRenderer.on('anti-afk-status', (_, data) => {
      callback(data);
    });
  }
}); 