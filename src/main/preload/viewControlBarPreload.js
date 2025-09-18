const { contextBridge, ipcRenderer } = require('electron');

// Expose secure APIs to renderer
contextBridge.exposeInMainWorld('electronAPI', {
  toggleFullscreen: () => {
    // Get view id from URL
    const urlParams = new URLSearchParams(window.location.search);
    const viewId = urlParams.get('viewId');
    
    if (viewId !== null) {
      // Send event to main process with view ID
      ipcRenderer.send('toggle-view-fullscreen', parseInt(viewId));
    }
  },
  
  openDevTools: (viewId) => {
    if (viewId !== null) {
      // Send event to main process with view ID
      ipcRenderer.send('open-view-devtools', parseInt(viewId));
    }
  },
  
  reloadView: (viewId) => {
    if (viewId !== null) {
      // Send event to main process with view ID
      ipcRenderer.send('reload-view', parseInt(viewId));
    }
  },

  // Listen for fullscreen state changes from main process
  onFullscreenChange: (callback) => {
    ipcRenderer.on('fullscreen-state-changed', (event, isFullscreen) => {
      callback(isFullscreen);
    });
  }
}); 