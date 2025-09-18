const { contextBridge, ipcRenderer } = require('electron');

// Expose synchronization API to panel
contextBridge.exposeInMainWorld('syncAPI', {
  // Request initial state of views
  requestViewsState: () => {
    ipcRenderer.send('request-views-state');
  },

  // Synchronize selected views
  synchronizeViews: (selectedIndices) => {
    ipcRenderer.send('synchronize-views', selectedIndices);
  },

  // Listen for view state updates
  onViewsUpdate: (callback) => {
    ipcRenderer.on('views-state-update', (event, viewsData) => {
      callback(viewsData);
    });
  },

  // Send keyboard event to main process
  sendKeyboardEvent: (keyEvent) => {
    // Send event to main process as-is, without transformation
    ipcRenderer.send('keyboard-event', keyEvent);
  }
}); 