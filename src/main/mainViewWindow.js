const { BrowserWindow, BrowserView, ipcMain, app, globalShortcut, Menu } = require('electron');
const path = require('path');
const { FullScreenSpooferScript } = require('./fullscreenSpoofer');
const fs = require('fs');
const url = require('url');
const MacroManager = require('./macro');

// Script to simulate that the window is always active
const AlwaysActiveWindowScript = `
  // Replace document.hasFocus() to always return true
  const originalHasFocus = document.hasFocus;
  document.hasFocus = function() { return true; };
  
  // Define document.visibilityState as always "visible"
  Object.defineProperty(document, 'visibilityState', {
    get: function() { return 'visible'; }
  });
  
  // Define document.hidden as always false
  Object.defineProperty(document, 'hidden', {
    get: function() { return false; }
  });
  
  // Handle document visibility events
  const fireVisibilityChange = (type) => {
    const evt = new Event('visibilitychange');
    document.dispatchEvent(evt);
  };
  
  // Intercept blur events and simulate focus
  window.addEventListener('blur', function(e) {
    setTimeout(() => {
      const focusEvent = new FocusEvent('focus');
      window.dispatchEvent(focusEvent);
      document.dispatchEvent(focusEvent);
      if (document.activeElement && document.activeElement.blur) {
        const focusedElement = document.activeElement;
        focusedElement.dispatchEvent(focusEvent);
      }
    }, 0);
  }, true);
  
  // Function to ensure videos continue playing
  const keepVideosPlaying = () => {
    document.querySelectorAll('video, audio').forEach(media => {
      if (media.paused && !media.ended && media.autoplay !== false) {
        media.play().catch(e => {});
      }
    });
  };
  
  // Periodically check media that might have been paused
  setInterval(keepVideosPlaying, 1000);
  
  // CSS styles to maintain active appearance
  const styleElement = document.createElement('style');
  styleElement.textContent = \`
    /* Prevent elements from changing appearance when window is inactive */
    :root, body, * {
      opacity: 1 !important;
      filter: none !important;
      animation-play-state: running !important;
      transition-property: none important;
    }
    
    /* Ensure videos and animations maintain full visibility */
    video, audio, canvas, iframe {
      opacity: 1 !important;
    }
    
    /* Remove specific filters that might be applied in inactive mode */
    *:not(:focus-within) {
      filter: none !important;
    }
  \`;
  document.head.appendChild(styleElement);
  
  console.log('[AlwaysActiveWindow] Module activated');
`;

class MainViewWindow {
  constructor(config) {
    // Define the icon path
    const iconPath = path.join(__dirname, '../../build/icon.ico');

    this.config = config;
    this.views = [];
    this.scrollPosition = { x: 0, y: 0 };
    this.lastScrollUpdateTime = 0;
    this.isScrolling = false;
    this.scrollTimeout = null;
    this.viewsVisibility = new Map(); // To keep track of visible views
    this.fullscreenView = null; // To track the fullscreen view

    // Define control bar heights at initialization
    this.controlBarHeight = 30; // Only the integrated control bar now
    this.gameControlBarHeight = 0; // No separate game control bar
    this.totalControlBarHeight = this.controlBarHeight;

    // Initialize number of views per row based on mode
    this.viewsPerRow = config.mode === 'multiplayer' ? 6 : 4;

    // Initialize synchronization configuration
    this.syncConfig = {
      groups: [],
      lastActive: null
    };

    // Initialize macro manager
    this.macroManager = new MacroManager(this);

    // Add property to track random movement macro state
    this.randomMovementActive = false;

    // Add properties to handle random movement timeouts
    this.randomMovementTimeouts = [];
    this.randomMovementIntervalId = null;

    // Add properties for synchronized movements
    this.centralMovementController = {
      isRunning: false,
      currentSequence: [],
      currentIndex: 0,
      lastDirection: null,
      recentMoves: [],
      timeoutIds: []
    };

    // Create main window
    this.window = new BrowserWindow({
      width: 2200,
      height: 900,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, 'controlBarPreload.js')
      },
      title: 'Multi View Browser',
      show: false,
      backgroundColor: '#000000',
      icon: iconPath
    });

    // Load control bar as main page
    const { mode } = this.config;
    let controlBarPath;
    
    if (mode === 'warzone') {
      controlBarPath = path.join(__dirname, '../renderer/controlbarWarzone.html');
    } else {
      // For multiplayer and cdl, use the same bar but with different parameters
      controlBarPath = path.join(__dirname, '../renderer/controlbarMultiplayer.html');
    }
    
    this.window.loadFile(controlBarPath, {
      search: `mode=${this.config.mode}`
    });

    // Create game mode specific control bar
    this.gameControlBar = null;

    this.window.once('ready-to-show', () => {
      this.window.show();
      this.setupBrowserViews();
      // No longer need to create separate game control bar since it's now the main window
      this.setupScrollListeners();
      // Initialize default synchronization group
      this.initDefaultSyncGroup();
      // Setup global keyboard shortcuts
      this.setupGlobalKeyboardHandlers();
    });

    // Handle window resizing
    this.window.on('resize', () => {
      this.resizeViews();
      this.updateViewsVisibility();
      // No longer need to position separate game control bar
    });

    // Configure IPC handlers
    this.setupIpcHandlers();

    // Add new property for synchronization window
    this.syncWindow = null;

    // Load server settings from localStorage
    this.loadServerSettings();
  }

  // Method to load server settings from localStorage
  loadServerSettings() {
    console.log('Loading server settings');

    // Default
    global.serverConfig = {
      region: 'default',
      bypassRestriction: 'off',
      hostBitrate: 5000000,
      playerBitrate: 500000,
      resolution: '720p'
    };

    // Ask renderer process to retrieve settings from localStorage
    this.window.webContents.once('did-finish-load', () => {
      this.window.webContents.executeJavaScript(`
        (function() {
          try {
            const betterXcloudSettings = localStorage.getItem('BetterXcloud');
            if (betterXcloudSettings) {
              console.log('BetterXcloud settings found:', betterXcloudSettings);
              return betterXcloudSettings;
            }
            return null;
          } catch(err) {
            console.error('Error retrieving settings:', err);
            return null;
          }
        })()
      `).then(result => {
        if (result) {
          try {
            const settings = JSON.parse(result);
            console.log('Settings loaded:', settings);

            // Update server configuration
            if (settings["server.region"]) {
              global.serverConfig.region = settings["server.region"];
            }

            if (settings["server.bypassRestriction"]) {
              global.serverConfig.bypassRestriction = settings["server.bypassRestriction"];
            }

            // Retrieve video resolution
            if (settings["stream.video.resolution"]) {
              global.serverConfig.resolution = settings["stream.video.resolution"];
            }

            // Retrieve bitrate values
            if (settings["host.bitrate"]) {
              global.serverConfig.hostBitrate = settings["host.bitrate"];
            }

            if (settings["player.bitrate"]) {
              global.serverConfig.playerBitrate = settings["player.bitrate"];
            }

            console.log('Server configuration updated:', global.serverConfig);
          } catch (error) {
            console.error('Error parsing settings:', error);
          }
        } else {
          console.log('No BetterXcloud settings found, using default values');
        }
      }).catch(err => {
        console.error('Error executing settings retrieval script:', err);
      });
    });
  }

  // Initialize default synchronization group
  initDefaultSyncGroup() {
    console.log('Initializing default synchronization group');

    // Create default group with all views
    const allViewIndices = this.views.map(view => view.viewIndex);

    if (allViewIndices.length > 0) {
      // Create new default group
      const defaultGroup = {
        id: 'default',
        name: 'Default Group',
        views: allViewIndices,
        active: true
      };

      // Add group to configuration
      this.syncConfig.groups = [defaultGroup];
      this.syncConfig.lastActive = 'default';

      // Mark all views as synchronized
      this.views.forEach(view => {
        view.isSynchronized = true;
      });

      console.log(`Default group created with ${allViewIndices.length} views`);
    } else {
      console.warn('No views available to create default group');
    }
  }

  // Create game mode specific control bar
  // createGameControlBar() - No longer needed since control bar is now the main window
  // The control bar functionality is now integrated into the main window HTML
  
  // positionGameControlBar() - No longer needed since control bar is now the main window
  // The control bar is positioned as part of the main window layout

  // Configure IPC handlers for communication with renderer
  setupIpcHandlers() {
    console.log('Configuring IPC handlers for scrolling');

    ipcMain.on('container-scrolled', (event, position) => {
      console.log('Container-scrolled event received:', position);
      this.throttledUpdateViewPositions(position);
    });

    ipcMain.on('wheel-scrolled', (event, delta) => {
      console.log('Wheel-scrolled event received:', delta);
      this.handleWheelScroll(delta);
    });

    ipcMain.on('keyboard-scroll', (event, data) => {
      console.log('Keyboard-scroll event received:', data);
      this.handleKeyboardScroll(data);
    });

    // Handler for 'execute-macro' event
    ipcMain.on('execute-macro', (event, data) => {
      console.log('Execute macro request:', data);

      // Use macro manager
      this.macroManager.executeMacro(data.macroId, data.gameMode);
    });

    // Handler for 'open-sync-panel' event
    ipcMain.on('open-sync-panel', () => {
      this.openSyncPanel();
    });

    // Handler for 'open-macro-panel' event
    ipcMain.on('open-macro-panel', (event, gameMode) => {
      // If game mode is specified, temporarily update configuration
      if (gameMode) {
        const savedMode = this.config.mode;
        this.config.mode = gameMode;
        this.openMacroPanel();
        this.config.mode = savedMode;
      } else {
        this.openMacroPanel();
      }
    });

    // Enhanced Anti-AFK System IPC Handlers
    ipcMain.handle('start-anti-afk', (event, config) => {
      console.log('Start Anti-AFK request:', config);
      try {
        const success = this.macroManager.startAntiAfk(config);
        
        // Notify all macro panels about status change
        if (this.macroWindow && !this.macroWindow.isDestroyed()) {
          this.macroWindow.webContents.send('anti-afk-status', {
            active: success,
            config: this.macroManager.antiAfkConfig
          });
        }
        
        return success;
      } catch (error) {
        console.error('Error starting Anti-AFK:', error);
        return false;
      }
    });

    ipcMain.on('stop-anti-afk', (event) => {
      console.log('Stop Anti-AFK request');
      try {
        this.macroManager.stopAntiAfk();
        
        // Notify all macro panels about status change
        if (this.macroWindow && !this.macroWindow.isDestroyed()) {
          this.macroWindow.webContents.send('anti-afk-status', {
            active: false,
            config: this.macroManager.antiAfkConfig
          });
        }
      } catch (error) {
        console.error('Error stopping Anti-AFK:', error);
      }
    });

    ipcMain.on('configure-anti-afk', (event, config) => {
      console.log('Configure Anti-AFK request:', config);
      try {
        this.macroManager.configureAntiAfk(config);
      } catch (error) {
        console.error('Error configuring Anti-AFK:', error);
      }
    });

    ipcMain.handle('get-anti-afk-status', (event) => {
      try {
        return this.macroManager.getAntiAfkStatus();
      } catch (error) {
        console.error('Error getting Anti-AFK status:', error);
        return {
          active: false,
          config: {},
          activeIntervals: 0,
          targetViews: 0
        };
      }
    });

    // Handler for 'open-settings' event
    ipcMain.on('open-settings', () => {
      this.openSettings();
    });

    // Handler for 'reload-view' event
    ipcMain.on('reload-view', (event, viewId) => {
      console.log(`Reload view request for view ${viewId}`);

      // Check if view ID is valid
      if (viewId >= 0 && viewId < this.views.length) {
        const view = this.views[viewId];
        if (view && view.webContents && !view.webContents.isDestroyed()) {
          console.log(`Reloading view ${viewId} (${view.viewType} ${view.viewNumber})`);
          view.webContents.reload();
        } else {
          console.log(`View ${viewId} is invalid or destroyed`);
        }
      } else {
        console.log(`Invalid view ID: ${viewId}`);
      }
    });

    // Handler for 'toggle-view-fullscreen' event
    ipcMain.on('toggle-view-fullscreen', (event, viewId) => {
      console.log(`Toggle fullscreen mode for view ${viewId}`);

      // Check if view ID is valid
      if (viewId >= 0 && viewId < this.views.length) {
        const view = this.views[viewId];
        this.toggleViewFullscreen(view);
      }
    });

    // Handler for 'open-view-devtools' event
    ipcMain.on('open-view-devtools', (event, viewId) => {
      console.log(`Open DevTools for view ${viewId}`);

      // Check if view ID is valid
      if (viewId >= 0 && viewId < this.views.length) {
        const view = this.views[viewId];
        if (view && view.webContents && !view.webContents.isDestroyed()) {
          view.webContents.openDevTools({ mode: 'detach' });
        }
      }
    });

    // Handler for 'close-current-window' event
    ipcMain.on('close-current-window', () => {
      console.log('Close window request received');
      // Close settings window if it exists
      if (this.settingsWindow) {
        console.log('Closing settings window');
        this.settingsWindow.close();
        this.settingsWindow = null;

        // Reload settings and update existing views
        this.reloadSettingsAndUpdateViews();
      }
    });

    // Handler for 'reload-all-views' event
    ipcMain.on('reload-all-views', () => {
      console.log('Reload all views request received');
      this.reloadAllViews();
    });

    // Handler for 'get-current-settings' event
    ipcMain.on('get-current-settings', (event) => {
      console.log('Get current settings request received');
      event.reply('current-settings', global.serverConfig || {});
    });

    // Handler for 'keyboard-event' event for synchronized views
    ipcMain.on('keyboard-event', (event, keyEvent) => {
      console.log('Keyboard event received for synchronization:', keyEvent);
      this.handleKeyboardEvent(keyEvent);
    });

    // Handler for 'request-views-state' event
    ipcMain.on('request-views-state', (event) => {
      this.updateSyncPanel();
    });

    // Handler for 'request-macros' event
    ipcMain.on('request-macros', (event, gameMode) => {
      // In the future, we might dynamically load macros from a configuration
      // For now, we do nothing as macros are defined on the client side
      console.log(`Request for macros for mode: ${gameMode}`);
    });

    // Handler for synchronizing views
    ipcMain.on('synchronize-views', (event, selectedIndices) => {
      this.synchronizeViews(selectedIndices);
    });

    // Keyboard event handler
    ipcMain.on('keyboard-event', (event, keyEvent) => {
      // Propagate keyboard event to synchronized views
      this.handleKeyboardEvent(keyEvent);
    });
  }

  // Method to check if a view is visible
  isViewVisible(view) {
    // Check if view exists in our collection
    const index = this.views.indexOf(view);
    if (index === -1) return false;

    // Use visibility Map to determine if view is visible
    return this.viewsVisibility.get(index) === true;
  }

  // Improve stopRandomMovements method to stop all movements
  stopRandomMovements() {
    console.log('Stopping random movements');

    // Disable macro flag
    this.randomMovementActive = false;

    // Stop all synchronized movements
    this.stopAllSynchronizedMovements();

    console.log('All random movements stopped successfully');
  }

  // Improved method to synchronize views with movement state handling
  synchronizeViews(selectedIndices) {
    // Save currently synchronized views for comparison
    const previouslySynchronized = this.views.filter(v => v.isSynchronized).map(v => v.viewIndex);

    // Reset synchronization state
    this.views.forEach(view => {
      view.isSynchronized = false;
    });

    // Mark selected views as synchronized
    selectedIndices.forEach(index => {
      const view = this.views.find(v => v.viewIndex === index);
      if (view) {
        view.isSynchronized = true;
      }
    });

    // Update synchronization configuration
    if (selectedIndices.length > 0) {
      const existingDefaultGroup = this.syncConfig.groups.find(g => g.id === 'default');

      if (existingDefaultGroup) {
        // Update existing group
        existingDefaultGroup.views = selectedIndices;
        existingDefaultGroup.active = true;
      } else {
        // Create new group
        const newGroup = {
          id: 'default',
          name: 'Default Group',
          views: selectedIndices,
          active: true
        };

        // Reset groups and add new one
        this.syncConfig.groups = [newGroup];
        this.syncConfig.lastActive = 'default';
      }
    }

    // If random movement macro is active
    if (this.randomMovementActive) {
      // Find views that have been desynchronized
      const desynchronizedViews = previouslySynchronized.filter(index => !selectedIndices.includes(index));

      // Stop movements in these specific views
      desynchronizedViews.forEach(index => {
        const view = this.views.find(v => v.viewIndex === index);
        if (view && view.webContents && !view.webContents.isDestroyed()) {
          console.log(`Stopping movements for desynchronized view ${view.viewNumber}`);
          view.webContents.executeJavaScript(`
            if (typeof window.clearRandomMovements === 'function') {
              window.clearRandomMovements();
              console.log('Movements stopped due to desynchronization');
            }
          `).catch(err => {
            console.log(`Error stopping movements in view ${view.viewNumber}:`, err.message);
          });
        }
      });

      // If new views have been synchronized
      const newlySynchronized = selectedIndices.filter(index => !previouslySynchronized.includes(index));

      if (newlySynchronized.length > 0) {
        console.log(`${newlySynchronized.length} new views synchronized, injecting current movement state`);

        // Inject current movement state into new views
        newlySynchronized.forEach(index => {
          const view = this.views.find(v => v.viewIndex === index);
          if (view) {
            this.injectCurrentMovementState(view);
          }
        });
      }
    }

    this.updateSyncPanel();
  }

  // Method to stop all movements in all views
  stopAllSynchronizedMovements() {
    console.log('Stopping all synchronized movements');

    // Stop central controller
    this.centralMovementController.isRunning = false;

    // Clear all central timeouts
    if (this.centralMovementController.timeoutIds.length > 0) {
      this.centralMovementController.timeoutIds.forEach(id => clearTimeout(id));
      this.centralMovementController.timeoutIds = [];
    }

    // Clear other timeouts and intervals
    if (this.randomMovementTimeouts && this.randomMovementTimeouts.length > 0) {
      this.randomMovementTimeouts.forEach(id => clearTimeout(id));
      this.randomMovementTimeouts = [];
    }

    if (this.randomMovementIntervalId) {
      clearInterval(this.randomMovementIntervalId);
      this.randomMovementIntervalId = null;
    }

    // Reset controller state
    this.centralMovementController.currentIndex = 0;
    this.centralMovementController.currentSequence = [];

    // Stop movements in each view
    const synchronizedViews = this.getAllSynchronizedViews();
    synchronizedViews.forEach(view => {
      if (view.webContents && !view.webContents.isDestroyed()) {
        view.webContents.executeJavaScript(`
          if (typeof window.clearRandomMovements === 'function') {
            window.clearRandomMovements();
          }
        `).catch(() => { });
      }
    });

    // Release all keys in each view
    this.views.forEach(view => this.releaseAllKeysInView(view));
  }

  // Method to release all keys in a view
  releaseAllKeysInView(view) {
    if (!view || !view.webContents || view.webContents.isDestroyed()) {
      return;
    }

    try {
      const releaseScript = `
        (function() {
          try {
            console.log('Releasing all keys');
            
            // List of keys to release (in QWERTY order)
            const keysToRelease = ['w', 'a', 's', 'd', ' '];
            
            // Create and dispatch keyup events for each key
            keysToRelease.forEach(key => {
              try {
                if (window.releaseKey) {
                  window.releaseKey(key);
                } else {
                  const code = key === ' ' ? 'Space' : 'Key' + key.toUpperCase();
                  const keyCode = key === ' ' ? 32 : key.toUpperCase().charCodeAt(0);
                  
                  const keyEvent = new KeyboardEvent('keyup', {
                    key: key,
                    code: code,
                    keyCode: keyCode,
                    which: keyCode,
                    bubbles: true,
                    cancelable: true
                  });
                  
                  document.dispatchEvent(keyEvent);
                }
              } catch (keyErr) {
                console.error('Error releasing ' + key + ':', keyErr);
              }
            });
            
            if (window._gameKeyHandlers && typeof window._gameKeyHandlers.clearAllKeys === 'function') {
              window._gameKeyHandlers.clearAllKeys();
            }
            
            return "All keys released";
          } catch (e) {
            console.error('General error releasing keys:', e);
            return "Error: " + e.message;
          }
        })();
      `;

      view.webContents.executeJavaScript(releaseScript).catch(() => { });
    } catch (e) {
      console.error(`General error for view ${view.viewNumber}:`, e);
    }
  }

  // Method to inject current movement state into a newly synchronized view
  injectCurrentMovementState(view) {
    if (!view || !view.webContents || view.webContents.isDestroyed() || !view.isSynchronized || !this.randomMovementActive) {
      return;
    }

    console.log(`Injecting current movement state into view ${view.viewNumber}`);

    // If central controller is already running, inject script with current state
    if (this.centralMovementController.isRunning) {
      const currentState = JSON.stringify({
        lastDirection: this.centralMovementController.lastDirection,
        recentMoves: this.centralMovementController.recentMoves,
        currentIndex: this.centralMovementController.currentIndex
      });

      const initScript = `
        window.SYNC_STATE = ${currentState};
        console.log('Received synchronization state:', window.SYNC_STATE);
      `;

      view.webContents.executeJavaScript(initScript)
        .then(() => {
          // Once state injected, start movement script
          this.executeDirectMovementScript(view, true);
        })
        .catch(err => {
          console.error(`Error injecting state into view ${view.viewNumber}:`, err);
          // If there's an error, try starting the script without state
          this.executeDirectMovementScript(view, false);
        });
    } else {
      // If controller is not running, simply start the script
      this.executeDirectMovementScript(view, false);
    }
  }

  // Improved method to execute direct movement script with synchronization
  executeDirectMovementScript(view, joinExisting = false) {
    if (!view || !view.webContents || view.webContents.isDestroyed() || !view.isSynchronized || !this.randomMovementActive) {
      return;
    }

    console.log(`Executing movement script for view ${view.viewNumber}${joinExisting ? ' (rejoining existing sequence)' : ''}`);

    // Complete script to inject into view, modified to use synchronized movements
    const scriptContents = `
      (function() {
        console.log("Starting synchronized movement script");
        
        // Constants and variables - in QWERTY (WASD)
        const KEYS = {
          FORWARD: 'w',    // Forward (W in QWERTY)
          LEFT: 'a',       // Left (A in QWERTY)
          BACKWARD: 's',   // Backward (S in QWERTY)
          RIGHT: 'd',      // Right (D in QWERTY)
          JUMP: ' ',       // Jump (Space)
          ACTION: 'f'      // Action key (F)
        };
        
        // Possible directions
        const DIRECTIONS = [
          [KEYS.FORWARD],     // Forward
          [KEYS.LEFT],        // Left
          [KEYS.BACKWARD],    // Backward
          [KEYS.RIGHT],       // Right
          [KEYS.FORWARD, KEYS.LEFT],  // Diagonal forward-left
          [KEYS.FORWARD, KEYS.RIGHT], // Diagonal forward-right
          [KEYS.BACKWARD, KEYS.LEFT], // Diagonal backward-left
          [KEYS.BACKWARD, KEYS.RIGHT], // Diagonal backward-right
          [KEYS.FORWARD, KEYS.ACTION], // Forward + F
          [KEYS.LEFT, KEYS.ACTION],    // Left + F
          [KEYS.BACKWARD, KEYS.ACTION], // Backward + F
          [KEYS.RIGHT, KEYS.ACTION],   // Right + F
          [KEYS.FORWARD, KEYS.LEFT, KEYS.ACTION],  // Diagonal forward-left + F
          [KEYS.FORWARD, KEYS.RIGHT, KEYS.ACTION], // Diagonal forward-right + F
          [KEYS.BACKWARD, KEYS.LEFT, KEYS.ACTION], // Diagonal backward-left + F
          [KEYS.BACKWARD, KEYS.RIGHT, KEYS.ACTION] // Diagonal backward-right + F
        ];
        
        // Local state variables
        let isRunning = true;
        const timeoutIds = [];
        
        // Get synchronized state if it exists
        const syncState = window.SYNC_STATE || { 
          lastDirection: null,
          recentMoves: [],
          currentIndex: 0
        };
        
        console.log("Initial state:", syncState);
        
        // Function to send state to main process
        function sendStateToMain(state) {
          if (window.electronAPI && window.electronAPI.updateMovementState) {
            window.electronAPI.updateMovementState(state);
          }
        }
        
        // Function to listen for state updates from main process
        function listenForStateUpdates() {
          if (window.electronAPI && window.electronAPI.onMovementStateUpdate) {
            window.electronAPI.onMovementStateUpdate((state) => {
              Object.assign(syncState, state);
              console.log("State updated from main process:", syncState);
            });
          }
        }
        
        // Function to press a key
        function pressKey(key) {
          if (!isRunning) return false;
          try {
            console.log('Pressing ' + key);
            
            if (window.pressKey) {
              return window.pressKey(key);
            } else {
              const event = new KeyboardEvent('keydown', {
                key: key,
                code: key === ' ' ? 'Space' : 'Key' + key.toUpperCase(),
                keyCode: key === ' ' ? 32 : key.toUpperCase().charCodeAt(0),
                bubbles: true,
                cancelable: true
              });
              document.dispatchEvent(event);
              if (document.activeElement) {
                document.activeElement.dispatchEvent(event);
              }
              window.dispatchEvent(event);
              return true;
            }
          } catch(e) {
            console.error('Error pressing ' + key, e);
            return false;
          }
        }
        
        // Function to release a key
        function releaseKey(key) {
          try {
            console.log('Releasing ' + key);
            
            if (window.releaseKey) {
              return window.releaseKey(key);
            } else {
              const event = new KeyboardEvent('keyup', {
                key: key,
                code: key === ' ' ? 'Space' : 'Key' + key.toUpperCase(),
                keyCode: key === ' ' ? 32 : key.toUpperCase().charCodeAt(0),
                bubbles: true,
                cancelable: true
              });
              document.dispatchEvent(event);
              if (document.activeElement) {
                document.activeElement.dispatchEvent(event);
              }
              window.dispatchEvent(event);
              return true;
            }
          } catch(e) {
            console.error('Error releasing ' + key, e);
            return false;
          }
        }
        
        // Function to execute movement action
        window.executeMovementAction = function(action) {
          // Wrap in a promise that resolves immediately
          return new Promise((resolve, reject) => {
            try {
              if (!isRunning) {
                console.log('Cannot execute action: script stopped');
                resolve(false);
                return;
              }
              
              console.log('Executing action:', action);
              
              // If it's a jump
              if (action.type === 'jump') {
                const success = pressKey(KEYS.JUMP);
                
                if (success) {
                  const jumpReleaseId = setTimeout(() => {
                    releaseKey(KEYS.JUMP);
                  }, action.duration || 200);
                  
                  timeoutIds.push(jumpReleaseId);
                  resolve(true);
                } else {
                  console.error('Failed to press space');
                  resolve(false);
                }
                return;
              }
              
              // If it's a directional movement
              if (action.type === 'move') {
                // Apply all direction keys
                const allPressed = action.keys.every(key => pressKey(key));
                
                if (allPressed) {
                  // Schedule release
                  const releaseId = setTimeout(() => {
                    // Release all keys
                    action.keys.forEach(key => releaseKey(key));
                    
                    // If correction is needed
                    if (action.correction) {
                      setTimeout(() => {
                        const correctionPressed = pressKey(action.correction);
                        
                        if (correctionPressed) {
                          const correctionReleaseId = setTimeout(() => {
                            releaseKey(action.correction);
                          }, action.correctionDuration || 300);
                          
                          timeoutIds.push(correctionReleaseId);
                        }
                      }, 30);
                    }
                  }, action.duration || 200);
                  
                  timeoutIds.push(releaseId);
                  resolve(true);
                } else {
                  console.error('Failed to press certain keys');
                  resolve(false);
                }
                return;
              }
              
              console.error('Unknown action type:', action.type);
              resolve(false);
            } catch (error) {
              console.error('Error executing action:', error);
              reject(error);
            }
          });
        };
        
        // Function to stop all movements
        window.clearRandomMovements = function() {
          isRunning = false;
          
          // Clear all timeouts
          timeoutIds.forEach(id => clearTimeout(id));
          timeoutIds.length = 0;
          
          // Release all possible keys
          Object.values(KEYS).forEach(key => {
            releaseKey(key);
          });
          
          console.log('Random movements stopped');
        };
        
        // Initialize state update listeners
        listenForStateUpdates();
        
        // If joining an existing sequence, we don't need to start jumps
        if (${joinExisting}) {
          console.log("Joining existing sequence without initializing new movements");
        }
        
        return "Synchronized movement script started";
      })();
    `;

    // Execute script in view
    view.webContents.executeJavaScript(scriptContents)
      .then(result => {
        console.log(`Script result for view ${view.viewNumber}:`, result);

        // If this is a new sequence (no joinExisting), start central sequence if it's not already started
        if (!joinExisting && this.centralMovementController.isRunning && this.centralMovementController.currentIndex === 0) {
          this.startCentralMovementSequence();
        }
      })
      .catch(err => {
        console.error(`Error executing script for view ${view.viewNumber}:`, err);
      });
  }

  // Method to execute initial jump sequence
  executeJumpSequence(jumpIndex) {
    if (!this.randomMovementActive || !this.centralMovementController.isRunning) {
      return;
    }

    console.log(`Executing jump ${jumpIndex + 1}/3`);

    // Send jump command to all synchronized views
    const jumpAction = {
      type: 'jump',
      duration: 200
    };

    this.executeActionOnAllSynchronizedViews(jumpAction);

    // Continue with next jump or move
    if (jumpIndex < 2) {
      const nextJumpId = setTimeout(() => {
        this.executeJumpSequence(jumpIndex + 1);
      }, 500);

      this.centralMovementController.timeoutIds.push(nextJumpId);
    } else {
      // Move to random movements after 3 jumps
      const startMovementsId = setTimeout(() => {
        this.executeRandomMovement();
      }, 800);

      this.centralMovementController.timeoutIds.push(startMovementsId);
    }
  }

  // Method to execute random movement
  executeRandomMovement() {
    if (!this.randomMovementActive || !this.centralMovementController.isRunning) {
      return;
    }

    // Possible directions (like in the injected script) - in QWERTY (WASD + F)
    const directions = [
      ['w'],     // Forward (W in QWERTY)
      ['a'],     // Left (A in QWERTY)
      ['s'],     // Backward (S in QWERTY)
      ['d'],     // Right (D in QWERTY)
      ['w', 'a'], // Diagonal forward-left
      ['w', 'd'], // Diagonal forward-right
      ['s', 'a'], // Diagonal backward-left
      ['s', 'd'], // Diagonal backward-right
      ['w', 'f'], // Forward + F
      ['a', 'f'], // Left + F
      ['s', 'f'], // Backward + F
      ['d', 'f'], // Right + F
      ['w', 'a', 'f'], // Diagonal forward-left + F
      ['w', 'd', 'f'], // Diagonal forward-right + F
      ['s', 'a', 'f'], // Diagonal backward-left + F
      ['s', 'd', 'f']  // Diagonal backward-right + F
    ];

    const maxRecentMoves = 5;

    try {
      // 1. Choose a direction, avoiding the last used one
      const availableDirections = directions.filter(dir =>
        !this.centralMovementController.lastDirection ||
        JSON.stringify(dir) !== JSON.stringify(this.centralMovementController.lastDirection)
      );

      // Avoid recent movements as well
      const nonRecentDirections = availableDirections.filter(dir =>
        !this.centralMovementController.recentMoves.some(recent => JSON.stringify(dir) === JSON.stringify(recent)))

      // Use non-recent directions if possible, otherwise all available directions
      const directionPool = nonRecentDirections.length > 0 ? nonRecentDirections : availableDirections;

      let directionKeys = directionPool[Math.floor(Math.random() * directionPool.length)];

      // 2. Determine movement duration (between 50ms and 1500ms)
      let duration = Math.floor(Math.random() * 1450 + 50);

      // 3. If forward ('w') is chosen, 50% chance to replace it with backward ('s')
      let correctionKey = null;
      let correctionDuration = 0;

      if (directionKeys.includes('w') && Math.random() < 0.5) {
        // Switch to 's' and slightly increase duration
        directionKeys = ['s'];
        duration += Math.floor(Math.random() * 300 + 200); // +200-500ms

        // Add 'w' correction
        correctionKey = 'w';
        correctionDuration = duration + 100; // +0.1s
      }

      // 4. Create action
      const moveAction = {
        type: 'move',
        keys: directionKeys,
        duration: duration,
        correction: correctionKey,
        correctionDuration: correctionDuration
      };

      // 5. Execute action on all views
      this.executeActionOnAllSynchronizedViews(moveAction);

      // 6. Update movement history
      this.centralMovementController.recentMoves.push(directionKeys);
      if (this.centralMovementController.recentMoves.length > maxRecentMoves) {
        this.centralMovementController.recentMoves.shift();
      }
      this.centralMovementController.lastDirection = directionKeys;

      // 7. Schedule next movement with a random delay (500-1000ms)
      const totalDuration = duration + (correctionKey ? 30 + correctionDuration : 0);
      const nextDelay = totalDuration + Math.floor(Math.random() * 500 + 500);

      const timerId = setTimeout(() => {
        this.executeRandomMovement();
      }, nextDelay);

      this.centralMovementController.timeoutIds.push(timerId);

    } catch (error) {
      console.error('Error in central random movement:', error);

      // If there's an error, try continuing after a delay
      const errorRecoveryId = setTimeout(() => {
        this.executeRandomMovement();
      }, 2000);

      this.centralMovementController.timeoutIds.push(errorRecoveryId);
    }
  }

  // Method to start and control central movement sequence
  startCentralMovementSequence() {
    if (!this.randomMovementActive || !this.centralMovementController.isRunning) {
      return;
    }

    console.log('Starting central movement sequence');

    // Reset controller state
    this.centralMovementController.currentIndex = 0;
    this.centralMovementController.lastDirection = null;
    this.centralMovementController.recentMoves = [];

    // Start with 3 jumps
    this.executeJumpSequence(0);
  }

  // Execute action on all synchronized views
  executeActionOnAllSynchronizedViews(action) {
    const synchronizedViews = this.getAllSynchronizedViews();

    synchronizedViews.forEach(view => {
      if (view.webContents && !view.webContents.isDestroyed()) {
        try {
          // Convert action to JSON and escape special characters
          const actionJSON = JSON.stringify(action).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

          // Secure script that ensures executeMovementAction is available
          const safeScript = `
            (function() {
              try {
                if (typeof window.executeMovementAction === 'function') {
                  return window.executeMovementAction(${actionJSON});
                } else {
                  console.error('executeMovementAction not available in this view');
                  return false;
                }
              } catch (err) {
                console.error('Error executing action:', err);
                return false;
              }
            })();
          `;

          // Execute script securely
          view.webContents.executeJavaScript(safeScript)
            .then(result => {
              if (!result) {
                console.log(`Action not executed in view ${view.viewNumber}, function not available`);
              }
            })
            .catch(err => {
              console.error(`Error executing action in view ${view.viewNumber}:`, err);
            });
        } catch (e) {
          console.error(`Error preparing action for view ${view.viewNumber}:`, e);
        }
      }
    });
  }

  // Method to open synchronization panel
  openSyncPanel() {
    if (this.syncWindow) {
      this.syncWindow.focus();
      return;
    }

    // Get dimensions of primary screen
    const { width: screenWidth } = require('electron').screen.getPrimaryDisplay().workAreaSize;

    // Calculate width based on resolution
    // 350px for 1920px wide (1080p)
    const panelWidth = Math.round((550 * screenWidth) / 1920);

    // Fixed height for panel
    const panelHeight = 730;

    this.syncWindow = new BrowserWindow({
      width: panelWidth,
      height: panelHeight,
      title: 'Synchronization Panel',
      icon: path.join(__dirname, '../renderer/assets/icons/icon.png'),
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, 'preload', 'syncPanelPreload.js')
      }
    });

    this.syncWindow.loadFile(path.join(__dirname, '../renderer/syncPanel.html'));

    this.syncWindow.on('closed', () => {
      this.syncWindow = null;
    });

    // Update panel when state changes
    this.updateSyncPanel();
  }

  // Method to open macros panel
  openMacroPanel() {
    if (this.macroWindow) {
      this.macroWindow.focus();
      return;
    }

    // Get dimensions of primary screen
    const { width: screenWidth } = require('electron').screen.getPrimaryDisplay().workAreaSize;

    // Calculate width based on resolution
    const panelWidth = Math.round((550 * screenWidth) / 1920);

    // Fixed height for panel
    const panelHeight = 730;

    this.macroWindow = new BrowserWindow({
      width: panelWidth,
      height: panelHeight,
      title: 'Macros Panel',
      icon: path.join(__dirname, '../renderer/assets/icons/icon.png'),
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, 'preload', 'macroPanelPreload.js')
      }
    });

    // Pass current game mode in URL parameters
    this.macroWindow.loadFile(path.join(__dirname, '../renderer/macroPanel.html'), {
      query: { mode: this.config.mode }
    });

    this.macroWindow.on('closed', () => {
      this.macroWindow = null;
    });
  }

  // Method to open settings page
  openSettings() {
    if (this.settingsWindow) {
      this.settingsWindow.focus();
      return;
    }

    // Get dimensions of primary screen
    const { width: screenWidth } = require('electron').screen.getPrimaryDisplay().workAreaSize;

    // Calculate width based on resolution
    const panelWidth = Math.round((550 * screenWidth) / 1920);

    // Fixed height for panel
    const panelHeight = 730;

    this.settingsWindow = new BrowserWindow({
      width: panelWidth,
      height: panelHeight,
      title: 'Server Settings',
      icon: path.join(__dirname, '../renderer/assets/icons/icon.png'),
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, 'preload.js')
      }
    });

    this.settingsWindow.loadFile(path.join(__dirname, '../renderer/settings.html'));

    this.settingsWindow.on('closed', () => {
      this.settingsWindow = null;
    });
  }

  // Update synchronization panel data
  updateSyncPanel() {
    if (!this.syncWindow) return;

    const viewsData = {
      viewsPerRow: this.viewsPerRow,
      views: this.views.map((view, index) => ({
        index: view.viewIndex,
        type: view.viewType,
        number: view.viewNumber,
        isSynchronized: view.isSynchronized
      }))
    };

    this.syncWindow.webContents.send('views-update', viewsData);
  }

  // Method to update macro status in control bar
  updateControlBarMacroStatus(macroNumber, isActive) {
    // Check if main window exists (control bar is now integrated into main window)
    if (!this.window || !this.window.webContents || this.window.webContents.isDestroyed()) {
      console.log('Main window not available for macro status update');
      return;
    }

    // Send macro status to main window (integrated control bar)
    this.window.webContents.send('macro-status', {
      macroId: `macro${macroNumber}`,
      running: isActive,
      timestamp: Date.now()
    });

    console.log(`Macro ${macroNumber} status updated: ${isActive ? 'active' : 'inactive'}`);
  }

  /**
   * Get all synchronized views that are valid
   */
  getAllSynchronizedViews() {
    try {
      // First, check if synchronization configuration exists
      if (!this.syncConfig || !this.syncConfig.groups) {
        console.warn('No synchronization configuration - using all valid views');
        return this.getAllValidViews();
      }

      // Find active group (selected)
      const activeGroup = this.syncConfig.groups.find(g => g.active === true);
      if (!activeGroup || !activeGroup.views || activeGroup.views.length === 0) {
        console.warn('No active group or group without views - using all valid views');
        return this.getAllValidViews();
      }

      // Retrieve view indices in active group
      const viewIndices = activeGroup.views;

      // Retrieve corresponding view objects that are valid
      const synchronizedViews = viewIndices
        .map(index => this.views[index])
        .filter(view => {
          // Check if view exists
          if (!view) return false;

          // BrowserView doesn't have isDestroyed method, but webContents does
          // We check if webContents exists and is not destroyed
          return view.webContents && !view.webContents.isDestroyed();
        });

      console.log(`Found ${synchronizedViews.length} valid synchronized views`);
      
      // If no synchronized views are valid, fallback to all valid views
      if (synchronizedViews.length === 0) {
        console.warn('No valid synchronized views found - using all valid views as fallback');
        return this.getAllValidViews();
      }
      
      return synchronizedViews;
    } catch (error) {
      console.error('Error retrieving synchronized views:', error);
      return this.getAllValidViews();
    }
  }

  // Function to limit frequency of position updates during scrolling
  throttledUpdateViewPositions(position) {
    const now = Date.now();

    // If scrolling is very fast (less than 16ms between events), limit frequency
    if (now - this.lastScrollUpdateTime < 16) {
      return;
    }

    this.lastScrollUpdateTime = now;
    this.scrollPosition = position;
    this.updateViewPositions();

    // Indicate that we're scrolling
    this.isScrolling = true;

    // Reset scroll timeout
    if (this.scrollTimeout) {
      clearTimeout(this.scrollTimeout);
    }

    // After 150ms of no scrolling, consider scrolling finished
    this.scrollTimeout = setTimeout(() => {
      this.isScrolling = false;
      this.updateViewsVisibility(); // Update visibility of views once scrolling is finished
    }, 150);
  }

  // Handle scrolling with mouse wheel
  handleWheelScroll(delta) {
    // Calculate new scroll position
    const newY = Math.max(0, this.scrollPosition.y + delta.y);
    const maxScroll = this.calculateMaxScrollOffset();

    // Limit scroll position to maximum
    this.scrollPosition.y = Math.min(newY, maxScroll);

    // Update view positions
    this.throttledUpdateViewPositions(this.scrollPosition);
  }

  // Handle scrolling with keyboard
  handleKeyboardScroll(data) {
    const { key, amount } = data;
    const step = amount || 50; // Default step size

    if (key === 'ArrowDown' || key === 'PageDown') {
      const newY = Math.min(this.scrollPosition.y + step, this.calculateMaxScrollOffset());
      this.scrollPosition.y = newY;
    } else if (key === 'ArrowUp' || key === 'PageUp') {
      const newY = Math.max(0, this.scrollPosition.y - step);
      this.scrollPosition.y = newY;
    } else if (key === 'Home') {
      this.scrollPosition.y = 0;
    } else if (key === 'End') {
      this.scrollPosition.y = this.calculateMaxScrollOffset();
    }

    this.throttledUpdateViewPositions(this.scrollPosition);
  }

  // Configure scroll listeners from main window
  setupScrollListeners() {
    console.log('Configuring scroll listeners on main window');

    // Listen to mouse wheel events on main window
    this.window.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'mouseWheel') {
        console.log('Direct mouseWheel event:', input.deltaY);
        const scrollAmount = input.deltaY * 3; // Multiplier to speed up scrolling

        // Send scroll event via throttling system
        this.handleWheelScroll({
          x: 0,
          y: scrollAmount
        });

        event.preventDefault();
      } else if (input.type === 'keyDown') {
        // Handle navigation keys
        if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'].includes(input.key)) {
          console.log('KeyDown event for navigation:', input.key);
          let amount = 50; // Standard step size

          if (input.key === 'PageDown' || input.key === 'PageUp') {
            amount = 200; // Larger step size for Page Up/Down
          }

          this.handleKeyboardScroll({
            key: input.key,
            amount: amount
          });

          event.preventDefault();
        }
      }
    });

    // Communicate container size to renderer
    this.window.webContents.on('did-finish-load', () => {
      console.log('Window loaded, updating container size');
      this.updateContainerSize();
    });
  }

  // Calculate and communicate container size
  updateContainerSize() {
    const numViews = this.views.length;
    const totalHeight = this.calculateTotalContentHeight();

    console.log(`Updating container size: ${totalHeight}px for ${numViews} views`);

    // Send size to renderer to configure scroll area
    this.window.webContents.send('set-container-size', {
      width: this.window.getContentBounds().width,
      height: totalHeight
    });
  }

  // Calculate total content height
  calculateTotalContentHeight() {
    const numRows = Math.ceil(this.views.length / this.viewsPerRow);
    return numRows * (this.viewHeight + this.viewMargin) + this.totalControlBarHeight;
  }

  // Method to update view positions
  updateViewPositions() {
    this.views.forEach((view, index) => {
      this.positionView(view, index);
    });

    // Update visibility of views if we're not scrolling
    if (!this.isScrolling) {
      this.updateViewsVisibility();
    }
  }

  // Determine which views are visible and optimize their display
  updateViewsVisibility() {
    const { height } = this.window.getContentBounds();
    const visibleTop = this.scrollPosition.y;
    const visibleBottom = visibleTop + height;

    // Preload buffer (200px before and after visible area)
    const bufferSize = 200;
    const expandedTop = Math.max(0, visibleTop - bufferSize);
    const expandedBottom = visibleBottom + bufferSize;

    this.views.forEach((view, index) => {
      const row = Math.floor(index / this.viewsPerRow);
      const viewTop = this.totalControlBarHeight + (row * (this.viewHeight + this.viewMargin));
      const viewBottom = viewTop + this.viewHeight;

      // Check if view is within extended visible area
      const isVisible = (viewBottom >= expandedTop && viewTop <= expandedBottom);

      // If visibility state has changed
      if (this.viewsVisibility.get(index) !== isVisible) {
        if (isVisible) {
          // View has become visible
          this.positionView(view, index);
        } else {
          // View is no longer visible, move it off screen
          view.setBounds({ x: -10000, y: -10000, width: this.viewWidth, height: this.viewHeight });

          // Move control bar off screen as well
          if (view.controlBar) {
            view.controlBar.setBounds({ x: -10000, y: -10000, width: this.viewWidth, height: 20 });
          }
        }

        // Update visibility state
        this.viewsVisibility.set(index, isVisible);
      }
    });
  }

  // Calculate maximum scroll offset
  calculateMaxScrollOffset() {
    const { height } = this.window.getContentBounds();
    const totalHeight = this.calculateTotalContentHeight();
    return Math.max(0, totalHeight - height);
  }

  setupBrowserViews() {
    const { mode, viewCount } = this.config;
    const viewsPerRow = mode === 'multiplayer' ? 6 : 4;

    // Calculate dimensions of BrowserViews
    this.calculateViewDimensions(viewsPerRow, viewCount);

    // Performance optimization for large numbers of views (>50)
    if (viewCount > 50) {
      console.log(`Optimizing for ${viewCount} views - using performance mode`);
      // Create views in batches to prevent UI blocking
      this.createViewsInBatches(viewCount);
    } else {
      // Create BrowserViews normally for smaller counts
      for (let i = 0; i < viewCount; i++) {
        this.createBrowserView(i);
        // Initialize all views as not visible
        this.viewsVisibility.set(i, false);
      }
    }

    // Initial visibility update
    this.updateViewsVisibility();

    // Update container size
    this.updateContainerSize();

    // Create context menu
    this.setupContextMenu();

    // Setup click handlers
    this.setupClickHandlers();
  }

  // Performance optimization method for creating many views in batches
  createViewsInBatches(viewCount) {
    const batchSize = 10; // Create 10 views at a time
    let currentBatch = 0;
    
    const createBatch = () => {
      const startIndex = currentBatch * batchSize;
      const endIndex = Math.min(startIndex + batchSize, viewCount);
      
      console.log(`Creating views batch ${currentBatch + 1}: views ${startIndex} to ${endIndex - 1}`);
      
      for (let i = startIndex; i < endIndex; i++) {
        this.createBrowserView(i);
        // Initialize all views as not visible
        this.viewsVisibility.set(i, false);
      }
      
      currentBatch++;
      
      if (currentBatch * batchSize < viewCount) {
        // Schedule next batch with a small delay to prevent UI blocking
        setTimeout(createBatch, 50);
      } else {
        console.log(`Completed creating all ${viewCount} views in batches`);
      }
    };
    
    createBatch();
  }

  setupClickHandlers() {
    // Handle mouse clicks to activate BrowserViews
    this.window.on('click', (event) => {
      // Iterate over all visible views
      for (let i = 0; i < this.views.length; i++) {
        if (this.viewsVisibility.get(i) === true) {
          const view = this.views[i];
          const bounds = view.getBounds();

          // Check if click is within this view's bounds
          if (event.x >= bounds.x && event.x <= bounds.x + bounds.width &&
            event.y >= bounds.y && event.y <= bounds.y + bounds.height) {

            // Focus this view
            this.window.setTopBrowserView(view);
            view.webContents.focus();

            // Send click event to view
            view.webContents.sendInputEvent({
              type: 'mouseDown',
              x: event.x - bounds.x,
              y: event.y - bounds.y,
              button: 'left',
              clickCount: 1
            });

            view.webContents.sendInputEvent({
              type: 'mouseUp',
              x: event.x - bounds.x,
              y: event.y - bounds.y,
              button: 'left',
              clickCount: 1
            });

            // Stop propagation if we found a matching view
            return;
          }
        }
      }
    });
  }

  calculateViewDimensions(viewsPerRow, viewCount) {
    const { width, height } = this.window.getContentBounds();
    // Control bar heights are already defined in the constructor

    // Define margins
    this.horizontalMargin = Math.floor(width * 0.02); // 2% margin on each side for 6 browsers
    this.viewMargin = 40; // 40px margin between views for optimal spacing with 6 browsers

    // Determine number of rows needed
    const rows = Math.ceil(viewCount / viewsPerRow);

    // Calculate available space after lateral margins
    const availableWidth = width - (this.horizontalMargin * 2);
    // Calculate width of each view while considering margins between views
    const totalViewMargins = (viewsPerRow - 1) * this.viewMargin;
    this.viewWidth = Math.floor((availableWidth - totalViewMargins) / viewsPerRow);

    // Calculate height to maintain 16:9 aspect ratio (width / 16 * 9)
    this.viewHeight = Math.floor(this.viewWidth / 16 * 9);

    // Always maintain 16:9 aspect ratio, even if views exceed window size
    this.rows = rows;
    this.viewsPerRow = viewsPerRow;
  }

  createBrowserView(index) {
    // Define partition based on mode
    const partition = this.config.mode === 'cdl'
      ? `persist:cdl-profile-${index}`
      : `persist:view-${index}`;

    // Determine view type (host/player) and synchronization state
    const row = Math.floor(index / this.viewsPerRow);
    const col = index % this.viewsPerRow;
    const isHost = col === 0; // First view of each row is a host
    const viewType = isHost ? 'host' : 'player';
    const viewNumber = isHost ? row + 1 : (row * (this.viewsPerRow - 1)) + col;

    // Create a new BrowserView with memory optimizations for large view counts
    const webPreferences = {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'betterxcloudpreload.js'),
      partition: partition // Independent sessions with specific profile for CDL
    };

    // Add memory optimizations for large numbers of views (>50)
    if (this.config.viewCount > 50) {
      webPreferences.backgroundThrottling = false; // Prevent background throttling
      webPreferences.offscreen = false; // Disable offscreen rendering for better performance
      webPreferences.enableRemoteModule = false; // Disable remote module for security and performance
    }

    const view = new BrowserView({
      webPreferences: webPreferences
    });

    // Set the session language to English by modifying the user agent and setting accept languages
    const { session } = require('electron');
    const currentSession = view.webContents.session;

    // Set accept languages to English
    currentSession.setUserAgent(currentSession.getUserAgent(), 'en-US');

    // Disable auto-resize to avoid focus and mouse issues
    view.setAutoResize({ width: false, height: false });

    // Define type and synchronization properties
    view.viewType = viewType;      // 'host' or 'player'
    view.viewNumber = viewNumber;  // View number (1-N)
    view.isSynchronized = false;   // By default, views are not synchronized
    view.viewIndex = index;        // Keep index for reference

    this.window.addBrowserView(view);
    this.views.push(view);

    // Position the view
    this.positionView(view, index);

    // Create control bar for this view
    this.createViewControlBar(view, index);

    // Before loading URL, configure bitrate parameters based on view type
    view.webContents.on('did-finish-load', () => {
      // Inject custom scrollbar CSS
      view.webContents.insertCSS(`
        /* Custom scrollbar styling */
        ::-webkit-scrollbar {
          width: 8px !important;
          height: 8px !important;
        }
        
        ::-webkit-scrollbar-track {
          background: rgba(0, 0, 0, 0.1) !important;
          border-radius: 4px !important;
        }
        
        ::-webkit-scrollbar-thumb {
          background: #4db6ac !important;
          border-radius: 4px !important;
          border: 1px solid rgba(255, 255, 255, 0.2) !important;
        }
        
        ::-webkit-scrollbar-thumb:hover {
          background: #26a69a !important;
        }
        
        ::-webkit-scrollbar-corner {
          background: rgba(0, 0, 0, 0.1) !important;
        }
      `);
      // Check if server parameters have been set
      const serverConfig = global.serverConfig || {
        region: 'default',
        bypassRestriction: 'off',
        hostBitrate: 5000000,
        playerBitrate: 500000,
        resolution: '720p'
      };

      // Determine correct bitrate based on view type
      const bitrate = viewType === 'host' ? serverConfig.hostBitrate : serverConfig.playerBitrate;

      // Send configuration to view
      view.webContents.send('server-config', {
        region: serverConfig.region,
        bitrate: bitrate,
        bypassRestriction: serverConfig.bypassRestriction,
        resolution: serverConfig.resolution
      });

      console.log(`View ${viewNumber} (${viewType}) - Configuration: bitrate=${bitrate}, region=${serverConfig.region}, bypassRestriction=${serverConfig.bypassRestriction}, resolution=${serverConfig.resolution}`);

      // Inject direct script to configure Better X Cloud parameters
      const script = `
        (function() {
          try {
            console.log("Direct configuration of parameters for view ${viewType}");
            
            // Retrieve current settings or create a new object
            let settings = {};
            try {
              const existingSettings = localStorage.getItem("BetterXcloud");
              if (existingSettings) {
                settings = JSON.parse(existingSettings);
              }
            } catch (e) {
              console.error("Error retrieving settings:", e);
            }
            
            // Inject pressKey and releaseKey functions for macros
            window.pressKey = function(key) {
              console.log("PressKey called for:", key);
              try {
                const element = document.documentElement;
                const keyCode = key === 'Escape' ? 27 : 
                               key === ' ' ? 32 : 
                               key === 'Enter' ? 13 :
                               key === 'Tab' ? 9 :
                               key === 'F11' ? 122 :
                               key.charCodeAt(0);
                               
                const code = key === ' ' ? 'Space' : 
                           key === 'Escape' ? 'Escape' :
                           key === 'Enter' ? 'Enter' :
                           key === 'Tab' ? 'Tab' :
                           key === 'F11' ? 'F11' :
                           'Key' + key.toUpperCase();
                           
                const event = new KeyboardEvent('keydown', {
                  key: key,
                  code: code,
                  keyCode: keyCode,
                  which: keyCode,
                  bubbles: true,
                  cancelable: true
                });
                
                element.dispatchEvent(event);
                document.dispatchEvent(event);
                window.dispatchEvent(event);
                
                if (document.activeElement) {
                  document.activeElement.dispatchEvent(event);
                }
                
                return true;
              } catch(e) {
                console.error("Error pressing key:", e);
                return false;
              }
            };
            
            window.releaseKey = function(key) {
              console.log("ReleaseKey called for:", key);
              try {
                const element = document.documentElement;
                const keyCode = key === 'Escape' ? 27 : 
                               key === ' ' ? 32 : 
                               key === 'Enter' ? 13 :
                               key === 'Tab' ? 9 :
                               key === 'F11' ? 122 :
                               key.charCodeAt(0);
                               
                const code = key === ' ' ? 'Space' : 
                           key === 'Escape' ? 'Escape' :
                           key === 'Enter' ? 'Enter' :
                           key === 'Tab' ? 'Tab' :
                           key === 'F11' ? 'F11' :
                           'Key' + key.toUpperCase();
                           
                const event = new KeyboardEvent('keyup', {
                  key: key,
                  code: code,
                  keyCode: keyCode,
                  which: keyCode,
                  bubbles: true,
                  cancelable: true
                });
                
                element.dispatchEvent(event);
                document.dispatchEvent(event);
                window.dispatchEvent(event);
                
                if (document.activeElement) {
                  document.activeElement.dispatchEvent(event);
                }
                
                return true;
              } catch(e) {
                console.error("Error releaseKey:", e);
                return false;
              }
            };
            
            // Apply settings
            settings["server.region"] = "${serverConfig.region}";
            settings["server.bypassRestriction"] = "${serverConfig.bypassRestriction}";
            settings["stream.video.maxBitrate"] = ${bitrate};
            settings["stream.video.resolution"] = "${serverConfig.resolution}";
            
            // Store reference values
            settings["host.bitrate"] = ${serverConfig.hostBitrate};
            settings["player.bitrate"] = ${serverConfig.playerBitrate};
            
            // Save settings
            localStorage.setItem("BetterXcloud", JSON.stringify(settings));
            
            console.log("View ${viewType} - Settings configured:", {
              type: "${viewType}",
              bitrate: ${bitrate},
              region: "${serverConfig.region}",
              resolution: "${serverConfig.resolution}"
            });
            
            return true;
          } catch (error) {
            console.error("Error configuring settings:", error);
            return false;
          }
        })();
      `;

      view.webContents.executeJavaScript(script)
        .then(result => {
          console.log(`BetterXcloud settings configuration for view ${viewNumber} (${viewType}): ${result ? 'successful' : 'failed'}`);
        })
        .catch(error => {
          console.error(`Error configuring settings for view ${viewNumber}:`, error);
        });

      // Inject fullscreen spoofing script
      view.webContents.executeJavaScript(FullScreenSpooferScript)
        .then(() => {
          console.log(`FullScreen Spoofer injected into view ${index}`);
        })
        .catch(err => {
          console.error(`Error injecting FullScreen Spoofer into view ${index}:`, err);
        });

      // Inject AlwaysActiveWindow script
      this.injectAlwaysActiveWindow(view, index);
    });

    // Load xbox.com/en-US/play
    view.webContents.loadURL('https://www.xbox.com/en-US/play/launch/call-of-duty-black-ops-6---pack-cross-gen/9PF528M6CRHQ');

    // Open DevTools in detached mode for each view
    //view.webContents.openDevTools({ mode: 'detach' });
  }

  // Create an HTML control bar for each BrowserView
  createViewControlBar(view, index) {
    const row = Math.floor(index / this.viewsPerRow);
    const col = index % this.viewsPerRow;

    // Determine label type (Host for first view of each row, Bot for others)
    const isFirstInRow = col === 0;

    // Calculate host or bot number
    const hostNumber = row + 1; // Host number is based on row (starts at 1)

    // For bots, maintain global numbering from 1 to N
    let botNumber = 1;
    if (!isFirstInRow) {
      // Calculate global bot number
      // For each row, we have (viewsPerRow - 1) bots
      // Example: if viewsPerRow = 5, then row 0 = bots 1-4, row 1 = bots 5-8, etc.
      botNumber = (row * (this.viewsPerRow - 1)) + col;
    }

    const label = isFirstInRow ? `Host ${hostNumber}` : `Bot ${botNumber}`;

    // Create a BrowserView for the control bar with preload
    const controlBar = new BrowserView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, 'preload', 'viewControlBarPreload.js')
      }
    });

    this.window.addBrowserView(controlBar);

    // Load the HTML control bar file with label and view ID as parameters
    controlBar.webContents.loadFile(
      path.join(__dirname, '../renderer/viewControlBar.html'),
      { search: `label=${encodeURIComponent(label)}&viewId=${view.viewIndex}` }
    );

    // Store reference to this control bar with parent view
    view.controlBar = controlBar;

    // Position the control bar
    this.positionViewControlBar(view, index);
  }

  // Position the control bar of a view
  positionViewControlBar(view, index) {
    if (!view.controlBar) return;

    const row = Math.floor(index / this.viewsPerRow);
    const col = index % this.viewsPerRow;

    // Calculate x position considering margins
    const x = this.horizontalMargin + (col * (this.viewWidth + this.viewMargin));

    // Calculate y position considering margins between views and scrolling
    const y = this.totalControlBarHeight + (row * (this.viewHeight + this.viewMargin)) - this.scrollPosition.y + 50;

    // Control bar height
    const controlBarHeight = 20;

    // Position the control bar above the view
    view.controlBar.setBounds({
      x,
      y: Math.max(this.totalControlBarHeight, y),
      width: this.viewWidth,
      height: controlBarHeight
    });
  }

  positionView(view, index) {
    const row = Math.floor(index / this.viewsPerRow);
    const col = index % this.viewsPerRow;

    // Calculate x position considering margins
    const x = this.horizontalMargin + (col * (this.viewWidth + this.viewMargin));

    // Calculate y position considering margins between views and scrolling
    let y = this.totalControlBarHeight + (row * (this.viewHeight + this.viewMargin)) - this.scrollPosition.y + 50;

    // View control bar height
    const viewControlBarHeight = 20;

    // Ensure views don't overlap control bars
    // If y is negative, it means the view is going above the control bars
    if (y < this.totalControlBarHeight) {
      // Cut the part that overlaps the control bars
      const visibleHeight = this.viewHeight - (this.totalControlBarHeight - y);

      // Only show the visible part of the view below the control bars
      if (visibleHeight > 0) {
        view.setBounds({
          x,
          y: this.totalControlBarHeight + viewControlBarHeight,
          width: this.viewWidth,
          height: visibleHeight - viewControlBarHeight
        });
      } else {
        // If the view is completely hidden, place it off screen
        view.setBounds({ x: -10000, y: -10000, width: this.viewWidth, height: this.viewHeight });
      }
    } else {
      // Normal position if the view is completely below the control bars
      view.setBounds({
        x,
        y: y + viewControlBarHeight,
        width: this.viewWidth,
        height: this.viewHeight - viewControlBarHeight
      });
    }

    // Position the control bar of the view
    this.positionViewControlBar(view, index);
  }

  resizeViews() {
    // Recalculate dimensions
    this.calculateViewDimensions(this.viewsPerRow, this.views.length);

    // Update container size
    this.updateContainerSize();

    // Adjust current scroll if necessary
    const maxScroll = this.calculateMaxScrollOffset();
    if (this.scrollPosition.y > maxScroll) {
      this.scrollPosition.y = maxScroll;
    }

    // Reposition all views
    this.updateViewPositions();
  }

  // Function to inject the "Always Active Window" functionality
  injectAlwaysActiveWindow(view, index) {
    view.webContents.executeJavaScript(AlwaysActiveWindowScript)
      .then(() => {
        console.log(`AlwaysActiveWindow injected into view ${index}`);
      })
      .catch(err => {
        console.error(`Error injecting AlwaysActiveWindow into view ${index}:`, err);
      });
  }

  // Add method to setupContextMenu
  setupContextMenu() {
    const { Menu } = require('electron');

    // Define context menu template
    this.contextMenuTemplate = [
      {
        label: 'Reload all views',
        click: () => {
          this.views.forEach(view => {
            if (view.webContents) {
              view.webContents.reload();
            }
          });
        }
      },
      {
        label: 'Refresh layout',
        click: () => {
          this.resizeViews();
        }
      },
      { type: 'separator' },
      {
        label: 'Synchronization Panel',
        click: () => {
          this.openSyncPanel();
        }
      },
      {
        label: 'Macros Panel',
        click: () => {
          this.openMacroPanel();
        }
      }
    ];

    // Create context menu
    const contextMenu = Menu.buildFromTemplate(this.contextMenuTemplate);

    // Attach context menu to main window
    this.window.webContents.on('context-menu', (_, params) => {
      contextMenu.popup({ window: this.window });
    });
  }

  // Method to propagate movement state to other views
  propagateMovementState(state, excludeView) {
    const synchronizedViews = this.getAllSynchronizedViews();


    synchronizedViews.forEach(view => {
      // Don't send state to the view that generated it
      if (view !== excludeView && view.webContents && !view.webContents.isDestroyed()) {
        try {
          view.webContents.send('movement-state-update', state);
        } catch (e) {
          console.error(`Error propagating state to view ${view.viewNumber}:`, e);
        }
      }
    });
  }

  // Keyboard event handler
  handleKeyboardEvent(keyEvent) {
    // Get all synchronized views
    const synchronizedViews = this.getAllSynchronizedViews();

    if (synchronizedViews.length === 0) {
      console.log('No synchronized views to transmit keyboard events');
      return;
    }

    console.log(`Transmitting keyboard event ${keyEvent.type} (key: ${keyEvent.key})`);

    // Function to get the correct code for a key
    const getKeyCode = (key) => {
      if (key === ' ') return 'Space';
      if (key === 'Escape') return 'Escape';
      if (key === 'Shift') return 'ShiftLeft';
      if (key === 'Control') return 'ControlLeft';
      if (key === 'Alt') return 'AltLeft';
      if (key === 'Tab') return 'Tab';
      if (key === 'Enter') return 'Enter';
      if (key === 'Backspace') return 'Backspace';
      return 'Key' + key.toUpperCase();
    };

    // Direct approach - simulate macro execution
    if (keyEvent.type === 'keydown') {
      // For all keys, use the executeJavaScript approach
      const script = `
        (function() {
          try {
            // Try to use the pressKey function already injected by macros
            if (typeof window.pressKey === 'function') {
              window.pressKey('${keyEvent.key}');
              return "Key pressed via window.pressKey: ${keyEvent.key}";
            } else {
              // Fallback if function doesn't exist
              const element = document.documentElement;
              const event = new KeyboardEvent('keydown', {
                key: '${keyEvent.key}',
                code: '${getKeyCode(keyEvent.key)}',
                keyCode: ${keyEvent.key === 'Escape' ? 27 : (keyEvent.key === ' ' ? 32 : keyEvent.key.charCodeAt(0))},
                bubbles: true,
                cancelable: true
              });
              element.dispatchEvent(event);
              document.dispatchEvent(event);
              window.dispatchEvent(event);
              return "Key pressed via KeyboardEvent: ${keyEvent.key}";
            }
          } catch(e) {
            return "Error: " + e.message;
          }
        })();
      `;

      // Execute script in all synchronized views
      synchronizedViews.forEach(view => {
        if (view.webContents && !view.webContents.isDestroyed()) {
          view.webContents.executeJavaScript(script)
            .then(result => console.log(`View ${view.viewNumber} keydown:`, result))
            .catch(err => console.error(`Error view ${view.viewNumber}:`, err));
        }
      });
    } else if (keyEvent.type === 'keyup') {
      // For keyup events
      const script = `
        (function() {
          try {
            // Ensure all released keys are properly handled
            // Try to use the releaseKey function already injected by macros
            if (typeof window.releaseKey === 'function') {
              window.releaseKey('${keyEvent.key}');
              return "Key released via window.releaseKey: ${keyEvent.key}";
            } else {
              // Fallback if function doesn't exist
              const element = document.documentElement;
              const event = new KeyboardEvent('keyup', {
                key: '${keyEvent.key}',
                code: '${getKeyCode(keyEvent.key)}',
                keyCode: ${keyEvent.key === 'Escape' ? 27 : (keyEvent.key === ' ' ? 32 : keyEvent.key.charCodeAt(0))},
                bubbles: true,
                cancelable: true
              });
              element.dispatchEvent(event);
              document.dispatchEvent(event);
              window.dispatchEvent(event);
              return "Key released via KeyboardEvent: ${keyEvent.key}";
            }
          } catch(e) {
            return "Error: " + e.message;
          }
        })();
      `;

      // Execute script in all synchronized views
      synchronizedViews.forEach(view => {
        if (view.webContents && !view.webContents.isDestroyed()) {
          view.webContents.executeJavaScript(script)
            .then(result => console.log(`View ${view.viewNumber} keyup:`, result))
            .catch(err => console.error(`Error view ${view.viewNumber}:`, err));
        }
      });
    }
  }

  // Add method to handle fullscreen
  toggleViewFullscreen(view) {
    if (!view) return;

    console.log(`Toggling fullscreen for view ${view.viewIndex}`);

    if (this.fullscreenView === view) {
      // If view is already fullscreen, return to normal view
      console.log(`View ${view.viewIndex} exiting fullscreen`);
      this.exitFullscreen();
    } else {
      // If another view is fullscreen, exit it first
      if (this.fullscreenView) {
        console.log(`Exiting fullscreen for previous view ${this.fullscreenView.viewIndex}`);
        this.exitFullscreen();
      }
      // Put new view in fullscreen
      console.log(`View ${view.viewIndex} entering fullscreen`);
      this.enterFullscreen(view);
    }
  }

  // Method to enter fullscreen
  enterFullscreen(view) {
    const { width, height } = this.window.getContentBounds();

    // Save the fullscreen view
    this.fullscreenView = view;

    // Hide all other views
    this.views.forEach(v => {
      if (v !== view) {
        v.setBounds({ x: -10000, y: -10000, width: this.viewWidth, height: this.viewHeight });
        if (v.controlBar) {
          v.controlBar.setBounds({ x: -10000, y: -10000, width: this.viewWidth, height: 20 });
        }
      }
    });

    // Position the view control bar above other elements
    const controlBarHeight = 20;
    const additionalOffset = 22; // Additional spacing to move fullscreen view lower

    // Position view control bar in foreground (no separate game control bar needed)
    if (view.controlBar) {
      this.window.setTopBrowserView(view.controlBar); // Ensure control bar is on top
      view.controlBar.setBounds({
        x: 0,
        y: this.controlBarHeight + additionalOffset, // Position below main integrated control bar + additional offset
        width: width,
        height: controlBarHeight
      });
    }

    // Put selected view in fullscreen
    view.setBounds({
      x: 0,
      y: this.totalControlBarHeight + controlBarHeight + additionalOffset, // Account for both control bars + additional offset
      width: width,
      height: height - this.totalControlBarHeight - controlBarHeight - additionalOffset // Adjust height to account for additional offset
    });

    // Place view under control bar but above other elements
    this.window.setTopBrowserView(view);

    // Ensure view bar stays above everything
    if (view.controlBar) {
      this.window.setTopBrowserView(view.controlBar);

      // Update fullscreen button icon and notify control bar of fullscreen state
      view.controlBar.webContents.executeJavaScript(`
        // Update to reduce icon (zoomed view)
        const iconImg = document.querySelector('#fullscreen-btn img');
        if (iconImg) {
          iconImg.src = '../source/reduce.jpg';
          iconImg.alt = 'Reduce';
          console.log('🖥️ Main process: Applied REDUCE icon');
        }
        
        // Update internal state
        if (typeof isFullscreen !== 'undefined') {
          isFullscreen = true;
        }
        if (typeof window.isFullscreen !== 'undefined') {
          window.isFullscreen = true;
        }
        
        console.log('🖥️ Main process: ZOOMED mode activated - REDUCE icon should show');
      `);
    }
  }

  // Method to exit fullscreen
  exitFullscreen() {
    if (!this.fullscreenView) return;

    // Restore all views
    this.updateViewPositions();

    // Update fullscreen button icon and notify control bar of exit
    if (this.fullscreenView.controlBar) {
      this.fullscreenView.controlBar.webContents.executeJavaScript(`
        // Update to expand icon (small view)
        const iconImg = document.querySelector('#fullscreen-btn img');
        if (iconImg) {
          iconImg.src = '../source/expand.jpg';
          iconImg.alt = 'Expand';
          console.log('📱 Main process: Applied EXPAND icon');
        }
        
        // Update internal state
        if (typeof isFullscreen !== 'undefined') {
          isFullscreen = false;
        }
        if (typeof window.isFullscreen !== 'undefined') {
          window.isFullscreen = false;
        }
        
        console.log('📱 Main process: SMALL mode activated - EXPAND icon should show');
      `);
    }

    // Reset fullscreen view tracking
    this.fullscreenView = null;
  }

  // Method to setup global keyboard handlers
  setupGlobalKeyboardHandlers() {
    console.log('Setting up global keyboard handlers');
    
    // Register global ESC key shortcut for fullscreen exit
    globalShortcut.register('Escape', () => {
      if (this.fullscreenView) {
        console.log('Global ESC key pressed, exiting fullscreen');
        this.exitFullscreen();
      }
    });
    
    // Clean up global shortcuts when window is closed
    this.window.on('closed', () => {
      globalShortcut.unregisterAll();
    });
  }

  // Method to reload settings and update views
  reloadSettingsAndUpdateViews() {
    console.log('Reloading settings and updating views');
    // Execute a script in the main window to retrieve settings
    this.window.webContents.executeJavaScript(`
      (function() {
        try {
          const betterXcloudSettings = localStorage.getItem('BetterXcloud');
          if (betterXcloudSettings) {
            console.log('Settings BetterXcloud reloaded:', betterXcloudSettings);
            return betterXcloudSettings;
          }
          return null;
        } catch(err) {
          console.error('Error reloading settings:', err);
          return null;
        }
      })()
    `).then(result => {
      if (result) {
        try {
          const settings = JSON.parse(result);
          console.log('Settings loaded:', settings);

          // Update server configuration
          if (settings["server.region"]) {
            global.serverConfig.region = settings["server.region"];
          }

          if (settings["server.bypassRestriction"]) {
            global.serverConfig.bypassRestriction = settings["server.bypassRestriction"];
          }

          // Retrieve video resolution
          if (settings["stream.video.resolution"]) {
            global.serverConfig.resolution = settings["stream.video.resolution"];
          }

          // Retrieve bitrate values
          if (settings["host.bitrate"]) {
            global.serverConfig.hostBitrate = settings["host.bitrate"];
          }

          if (settings["player.bitrate"]) {
            global.serverConfig.playerBitrate = settings["player.bitrate"];
          }

          console.log('Server configuration updated:', global.serverConfig);

          // Update all views with the new configuration
          this.updateServerConfigInViews();
        } catch (error) {
          console.error('Error parsing settings:', error);
        }
      }
    }).catch(err => {
      console.error('Error executing settings retrieval script:', err);
    });
  }

  // Update server configuration in all views
  updateServerConfigInViews() {
    console.log('Updating server configuration in all views');

    // Retrieve current configuration
    const serverConfig = global.serverConfig || {
      region: 'default',
      bypassRestriction: 'off',
      hostBitrate: 5000000,
      playerBitrate: 500000
    };

    // Update all existing views
    this.views.forEach(view => {
      if (view && view.webContents && !view.webContents.isDestroyed()) {
        try {
          // Determine bitrate based on view type
          const bitrate = view.viewType === 'host' ? serverConfig.hostBitrate : serverConfig.playerBitrate;

          // Send configuration to view via IPC
          view.webContents.send('server-config', {
            region: serverConfig.region,
            bitrate: bitrate,
            bypassRestriction: serverConfig.bypassRestriction,
            resolution: serverConfig.resolution
          });

          // Inject direct script that applies settings to localStorage
          const injectionScript = `
            (function() {
              try {
                console.log("Direct injection of server settings");
                
                // Retrieve current settings
                let settings = {};
                try {
                  const existingSettings = localStorage.getItem("BetterXcloud");
                  if (existingSettings) {
                    settings = JSON.parse(existingSettings);
                  }
                } catch (e) {
                  console.error("Error retrieving existing settings:", e);
                }
                
                // Update settings with new configuration
                settings["server.region"] = "${serverConfig.region}";
                settings["server.bypassRestriction"] = "${serverConfig.bypassRestriction}";
                
                // Apply bitrate based on view type
                settings["stream.video.maxBitrate"] = ${bitrate};
                console.log("Bitrate injected for view ${view.viewType}:", ${bitrate});
                
                // Store reference values for settings
                settings["host.bitrate"] = ${serverConfig.hostBitrate};
                settings["player.bitrate"] = ${serverConfig.playerBitrate};
                
                // Apply resolution from server configuration
                settings["stream.video.resolution"] = "${serverConfig.resolution}";
                console.log("Resolution applied:", "${serverConfig.resolution}");
                
                // Save updated settings
                localStorage.setItem("BetterXcloud", JSON.stringify(settings));
                
                console.log("Server settings updated in localStorage:", 
                  { 
                    region: "${serverConfig.region}", 
                    bypassRestriction: "${serverConfig.bypassRestriction}", 
                    bitrate: ${bitrate},
                    resolution: settings["stream.video.resolution"]
                  });
                
                return true;
              } catch (error) {
                console.error("Error injecting server settings:", error);
                return false;
              }
            })();
          `;

          // Execute script in view
          view.webContents.executeJavaScript(injectionScript)
            .then(result => {
              console.log(`View ${view.viewNumber} (${view.viewType}) - Direct injection of settings: ${result ? 'successful' : 'failed'}`);

              // Reload page to apply new settings
              view.webContents.reload();
            })
            .catch(error => {
              console.error(`Error executing script for view ${view.viewNumber}:`, error);
            });

          console.log(`View ${view.viewNumber} (${view.viewType}) - Configuration updated: region=${serverConfig.region}, bypassRestriction=${serverConfig.bypassRestriction}, bitrate=${bitrate}`);
        } catch (error) {
          console.error(`Error updating view ${view.viewNumber}:`, error);
        }
      }
    });
  }

  /**
   * Get all valid views regardless of synchronization state
   * This method ensures all browser views are included for macro execution
   */
  getAllValidViews() {
    if (!this.views || this.views.length === 0) {
      console.warn('No views available');
      return [];
    }

    const validViews = this.views.filter(view => {
      if (!view) return false;
      if (!view.webContents) return false;
      if (view.webContents.isDestroyed()) return false;
      
      // Additional check: ensure the view is properly loaded
      try {
        view.webContents.getURL();
        return true;
      } catch (error) {
        console.warn(`View ${view.viewNumber || 'unknown'} not ready:`, error.message);
        return false;
      }
    });

    console.log(`Found ${validViews.length} total valid views out of ${this.views.length} views`);
    return validViews;
  }

  /**
   * Reload all browser views
   */
  reloadAllViews() {
    console.log('Starting reload of all views');
    
    if (!this.views || this.views.length === 0) {
      console.warn('No views to reload');
      return;
    }

    let reloadedCount = 0;
    let failedCount = 0;

    this.views.forEach((view, index) => {
      if (!view || !view.webContents || view.webContents.isDestroyed()) {
        console.warn(`View ${index} is invalid or destroyed, skipping reload`);
        failedCount++;
        return;
      }

      try {
        console.log(`Reloading view ${index} (${view.viewType || 'unknown'} ${view.viewNumber || 'N/A'})`);
        view.webContents.reload();
        reloadedCount++;
      } catch (error) {
        console.error(`Failed to reload view ${index}:`, error);
        failedCount++;
      }
    });

    console.log(`Reload completed: ${reloadedCount} successful, ${failedCount} failed out of ${this.views.length} total views`);
    
    // Update control bar to show reload status
    if (this.window && this.window.webContents && !this.window.webContents.isDestroyed()) {
      this.window.webContents.executeJavaScript(`
        console.log('All views reload completed: ${reloadedCount} successful, ${failedCount} failed');
      `).catch(() => {});
    }
  }
}

// Function to create a new instance of MainViewWindow
function createMainViewWindow(config) {
  return new MainViewWindow(config);
}

// Export the class and function
module.exports = {
  MainViewWindow,
  createMainViewWindow
};


