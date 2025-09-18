const { BrowserWindow } = require('electron');
const path = require('path');

class SelectionWindow {
  constructor() {
    // Define icon path
    const iconPath = path.join(__dirname, '../../build/icon.ico');

    this.window = new BrowserWindow({
      width: 550,
      height: 730,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, 'preload.js')
      },
      title: 'Setup Lobby',
      show: false,
      backgroundColor: '#1e1e2e',
      icon: iconPath
    });

    this.window.loadFile(path.join(__dirname, '../renderer/selection.html'));
    
    this.window.once('ready-to-show', () => {
      this.window.show();
    });

    // Uncomment to open DevTools
    // this.window.webContents.openDevTools();
  }
}

module.exports = SelectionWindow; 