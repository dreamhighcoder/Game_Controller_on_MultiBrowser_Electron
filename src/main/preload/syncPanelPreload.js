const { contextBridge, ipcRenderer } = require('electron');

// Expose secure APIs to interact with main process
contextBridge.exposeInMainWorld('syncAPI', {
  // Get current state of views
  requestViewsState: () => {
    ipcRenderer.send('request-views-state');
  },
  
  // Listen for view state updates
  onViewsUpdate: (callback) => {
    ipcRenderer.on('views-update', (_, data) => {
      callback(data);
    });
  },
  
  // Synchronize selected views
  synchronizeViews: (selectedIndices) => {
    ipcRenderer.send('synchronize-views', selectedIndices);
  },
  
  // Send keyboard event to main process
  sendKeyboardEvent: (keyEvent) => {
    // Send event to main process as-is, without transformation
    ipcRenderer.send('keyboard-event', keyEvent);
  }
}); 