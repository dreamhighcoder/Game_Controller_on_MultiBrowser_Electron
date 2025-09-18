/**
 * Fixed Macro management module for the application
 * Contains all available macros with proper sendInputEvent implementation
 */

class MacroManager {
  constructor(mainWindow) {
    this.mainWindow = mainWindow;
    this.randomMovementActive = false;
    this.afkHostActive = false;
    this.afkHostTimeoutId = null;
    this.afkPlayerActive = false;
    this.afkPlayerTimeoutId = null;
    this.afkHostAndPlayerActive = false;
    this.vKeyPressIntervalIds = [];
    this.mouseClickIntervalIds = [];
    this.movementTimeouts = [];
    
    // Initialize Anti-AFK configuration
    this.antiAfkConfig = {
      enabled: false,
      frequency: 5000, // Default 5 seconds, configurable down to 1ms
      actions: {
        look: true,        // Mouse movements (left, right, up, down)
        movement: true,    // WASD keys
        actions: true,     // Shoot, jump, F key
        controller: false  // Controller simulation
      },
      intensity: 'low'     // low, medium, high
    };
    
    this.antiAfkIntervals = [];
    this.antiAfkActive = false;
    
    // Initialize throttling map for key events
    this.keyThrottleMap = new Map();
  }

  /**
   * Execute macros based on ID and game mode
   */
  executeMacro(macroId, gameMode) {
    if (!this.mainWindow) return;
    console.log(`Executing macro ${macroId} for mode ${gameMode}`);

    // Check if it's macro10 (synchronization panel)
    if (macroId === 'macro10') {
      this.mainWindow.openSyncPanel();
      return;
    }
    
    // Check if it's macro11 (macros panel)
    if (macroId === 'macro11') {
      this.mainWindow.openMacroPanel();
      return;
    }

    // For centralized movement macros that should execute globally
    if (macroId === 'macro4') {
      this.toggleRandomMovements();
      return;
    }

    // Get target views with improved reliability
    let targetViews = this.getReliableTargetViews();
    
    console.log(`Executing macro ${macroId} on ${targetViews.length} views`);

    // If after all there are no valid views, do nothing
    if (targetViews.length === 0) {
      console.warn("No valid views found to execute macro.");
      return;
    }

    // Execute the appropriate macro on target views
    switch (macroId) {
      case 'macro1':
        this.executeMultiSearch(targetViews);
        break;
      case 'macro2':
        this.executeAbandonNext(targetViews);
        break;
      case 'macro3':
        this.executeFullscreen(targetViews);
        break;
      case 'macro5':
        this.executeAutoDrop(targetViews);
        break;
      case 'macro6':
        this.toggleAfkHost(targetViews);
        break;
      case 'macro7':
        this.toggleAfkPlayer(targetViews);
        break;
      case 'macro8':
        this.toggleAfkHostAndPlayer(targetViews);
        break;
      default:
        console.log('Unknown macro:', macroId);
    }
  }

  /**
   * Get reliable target views for macro execution
   * ENHANCED: Ensures ALL 98 browsers are targeted
   */
  getReliableTargetViews() {
    if (!this.mainWindow || !this.mainWindow.views) {
      console.warn("❌ No main window or views available");
      return [];
    }

    const totalViews = this.mainWindow.views.length;
    console.log(`🔍 Total views available: ${totalViews}`);

    // First, try to get synchronized views
    const synchronizedViews = this.mainWindow.getAllSynchronizedViews();
    
    // If synchronized views exist and are valid, use them
    if (synchronizedViews && synchronizedViews.length > 0) {
      const validSyncViews = synchronizedViews.filter(view => 
        view && view.webContents && !view.webContents.isDestroyed()
      );
      
      if (validSyncViews.length > 0) {
        console.log(`✅ Using ${validSyncViews.length}/${totalViews} synchronized views`);
        
        // CRITICAL: Ensure we're targeting ALL views, not just a subset
        if (validSyncViews.length < totalViews * 0.9) { // If less than 90% of views
          console.warn(`⚠️  Only ${validSyncViews.length}/${totalViews} views synchronized. Using fallback to ensure ALL views are targeted.`);
        } else {
          return validSyncViews;
        }
      }
    }

    // Fallback: get ALL valid views (this ensures no view is missed)
    const allValidViews = this.mainWindow.views.filter(view => {
      if (!view) return false;
      if (!view.webContents) return false;
      if (view.webContents.isDestroyed()) return false;
      
      // Additional check: ensure the view is properly loaded
      try {
        view.webContents.getURL();
        return true;
      } catch (error) {
        console.warn(`View ${view.viewNumber || view.viewIndex || 'unknown'} not ready:`, error.message);
        return false;
      }
    });

    console.log(`✅ Using ${allValidViews.length}/${totalViews} valid views (fallback mode)`);
    
    // CRITICAL CHECK: Warn if we're not targeting enough views
    if (allValidViews.length < totalViews * 0.8) { // If less than 80% of views
      console.error(`🚨 CRITICAL: Only ${allValidViews.length}/${totalViews} views are valid! This may indicate a problem with view initialization.`);
    }
    
    // ENHANCED: Add view indices for debugging
    const viewIndices = allValidViews.map(view => view.viewIndex || view.viewNumber || 'unknown').sort((a, b) => a - b);
    console.log(`📋 Target view indices: [${viewIndices.slice(0, 10).join(', ')}${viewIndices.length > 10 ? `, ...+${viewIndices.length - 10} more` : ''}]`);
    
    return allValidViews;
  }

  /**
   * Send key input to a view using Electron's native sendInputEvent
   * ENHANCED: Added throttling to prevent system overload
   */
  sendKeyToView(view, keyCode, duration = 100) {
    if (!view || !view.webContents || view.webContents.isDestroyed()) {
      return Promise.resolve(false);
    }

    // Add throttling to prevent rapid-fire calls
    const now = Date.now();
    const viewId = view.viewIndex || view.viewNumber || 'unknown';
    
    // Initialize throttle tracking if not exists
    if (!this.keyThrottleMap) {
      this.keyThrottleMap = new Map();
    }
    
    const lastCall = this.keyThrottleMap.get(viewId) || 0;
    const MIN_INTERVAL = 50; // Minimum 50ms between key events per view
    
    if (now - lastCall < MIN_INTERVAL) {
      // Too frequent, skip this call
      return Promise.resolve(false);
    }
    
    this.keyThrottleMap.set(viewId, now);

    // Map string keys to proper key codes for Electron sendInputEvent
    const keyMap = {
      'r': 'r',
      'R': 'r',
      'v': 'v',
      'V': 'v',
      'w': 'w',
      'W': 'w',
      'a': 'a',
      'A': 'a',
      's': 's',
      'S': 's',
      'd': 'd',
      'D': 'd',
      'q': 'q',
      'Q': 'q',
      'e': 'e',
      'E': 'e',
      'z': 'z',
      'Z': 'z',
      'x': 'x',
      'X': 'x',
      'c': 'c',
      'C': 'c',
      'f': 'f',
      'F': 'f',
      'space': 'space',
      'Space': 'space',
      'shift': 'shift',
      'Shift': 'shift',
      'control': 'ctrl',
      'Control': 'ctrl',
      'ctrl': 'ctrl',
      'Ctrl': 'ctrl',
      'escape': 'escape',
      'Escape': 'escape',
      'tab': 'tab',
      'Tab': 'tab',
      'enter': 'enter',
      'Enter': 'enter',
      'Return': 'enter',
      'f11': 'f11',
      'F11': 'f11'
    };

    // Get the proper key code
    const properKeyCode = keyMap[keyCode] || keyCode;

    return new Promise((resolve) => {
      try {
        // Validate view state before sending event
        if (!view.webContents || view.webContents.isDestroyed()) {
          resolve(false);
          return;
        }

        // Send keyDown event
        view.webContents.sendInputEvent({
          type: 'keyDown',
          keyCode: properKeyCode
        });
        
        // Release key after specified duration
        setTimeout(() => {
          // Double-check view state before keyUp
          if (view.webContents && !view.webContents.isDestroyed()) {
            try {
              view.webContents.sendInputEvent({
                type: 'keyUp',
                keyCode: properKeyCode
              });
              resolve(true);
            } catch (error) {
              console.error(`Error sending keyUp event for key ${keyCode}:`, error.message);
              resolve(false);
            }
          } else {
            // View was destroyed during key press duration
            resolve(false);
          }
        }, Math.max(duration, 10)); // Ensure minimum 10ms duration
        
      } catch (error) {
        console.error(`Error sending key ${keyCode} to view ${viewId}:`, error.message);
        resolve(false);
      }
    });
  }

  /**
   * Macro 1: Multi-Search (Press R)
   * ENHANCED: Ensures ALL 98 browsers receive the R key press
   */
  executeMultiSearch(views) {
    const totalViews = this.mainWindow ? this.mainWindow.views.length : 0;
    console.log(`🔍 Executing Multi-Search on ${views.length}/${totalViews} views`);
    
    let successCount = 0;
    let failCount = 0;
    
    views.forEach((view, index) => {
      if (!view || !view.webContents || view.webContents.isDestroyed()) {
        console.warn(`❌ View ${view.viewIndex || index + 1} is invalid, skipping`);
        failCount++;
        return;
      }

      console.log(`📤 Sending R key to view ${view.viewIndex || index + 1}`);
      this.sendKeyToView(view, 'r', 100).then((success) => {
        if (success) {
          successCount++;
          console.log(`✅ Multi-Search completed on view ${view.viewIndex || index + 1}`);
        } else {
          failCount++;
          console.error(`❌ Multi-Search failed on view ${view.viewIndex || index + 1}`);
        }
        
        // Log final results when all views are processed
        if (successCount + failCount === views.length) {
          console.log(`📊 Multi-Search Results: ${successCount} success, ${failCount} failed`);
          
          // CRITICAL: Alert if too many views failed
          if (totalViews >= 90 && failCount > totalViews * 0.1) {
            console.error(`🚨 CRITICAL: Multi-Search failed on ${failCount}/${totalViews} views!`);
          }
        }
      }).catch((error) => {
        failCount++;
        console.error(`❌ Multi-Search error on view ${view.viewIndex || index + 1}:`, error);
      });
    });
  }

  /**
   * Macro 2: Abandon and Next (Escape, Tab x2, Enter)
   */
  executeAbandonNext(views) {
    console.log(`Executing Abandon Next on ${views.length} views`);
    
    views.forEach((view, index) => {
      if (!view || !view.webContents || view.webContents.isDestroyed()) {
        console.warn(`View ${index + 1} is invalid, skipping`);
        return;
      }

      console.log(`Starting Abandon Next sequence on view ${index + 1}`);
      
      // Step 1: Press Escape
      this.sendKeyToView(view, 'Escape', 100).then(() => {
        console.log(`Escape completed on view ${index + 1}`);
        
        // Step 2: First Tab after 500ms
        setTimeout(() => {
          this.sendKeyToView(view, 'Tab', 100).then(() => {
            console.log(`First Tab completed on view ${index + 1}`);
            
            // Step 3: Second Tab after 200ms
            setTimeout(() => {
              this.sendKeyToView(view, 'Tab', 100).then(() => {
                console.log(`Second Tab completed on view ${index + 1}`);
                
                // Step 4: Enter after 200ms
                setTimeout(() => {
                  this.sendKeyToView(view, 'Return', 100).then(() => {
                    console.log(`Abandon Next sequence completed on view ${index + 1}`);
                  });
                }, 200);
              });
            }, 200);
          });
        }, 500);
      });
    });
  }

  /**
   * Macro 3: Fullscreen (F11)
   */
  executeFullscreen(views) {
    console.log(`Executing Fullscreen on ${views.length} views`);
    
    views.forEach((view, index) => {
      if (!view || !view.webContents || view.webContents.isDestroyed()) {
        console.warn(`View ${index + 1} is invalid, skipping`);
        return;
      }

      console.log(`Sending F11 key to view ${index + 1}`);
      this.sendKeyToView(view, 'F11', 100).then(() => {
        console.log(`Fullscreen completed on view ${index + 1}`);
      });
    });
  }

  /**
   * Macro 4: Random Movements (Toggle)
   * ENHANCED: Ensures ALL 98 browsers receive random movements
   */
  toggleRandomMovements() {
    this.randomMovementActive = !this.randomMovementActive;
    
    // Update visual status in control bar
    if (this.mainWindow.updateControlBarMacroStatus) {
      this.mainWindow.updateControlBarMacroStatus(4, this.randomMovementActive);
    }
    
    if (this.randomMovementActive) {
      const targetViews = this.getReliableTargetViews();
      const totalViews = this.mainWindow ? this.mainWindow.views.length : 0;
      
      console.log(`🎮 Starting Random Movements on ${targetViews.length}/${totalViews} views`);
      
      // CRITICAL: Ensure we're targeting enough views for 98 browser setup
      if (totalViews >= 90 && targetViews.length < totalViews * 0.9) {
        console.error(`🚨 CRITICAL: Random Movements targeting only ${targetViews.length}/${totalViews} views!`);
      }
      
      if (targetViews.length === 0) {
        console.log('No valid views available for random movements');
        this.randomMovementActive = false;
        if (this.mainWindow.updateControlBarMacroStatus) {
          this.mainWindow.updateControlBarMacroStatus(4, false);
        }
        return;
      }
      
      console.log(`Starting random movements on ${targetViews.length} views`);
      this.startRandomMovements(targetViews);
    } else {
      console.log('Stopping random movements');
      this.stopRandomMovements();
    }
  }

  /**
   * Start random movements on views
   */
  startRandomMovements(views) {
    if (!this.randomMovementActive) return;
    
    const keys = ['w', 'a', 's', 'd', 'f'];
    const randomKey = keys[Math.floor(Math.random() * keys.length)];
    
    console.log(`Executing random movement: ${randomKey} on ${views.length} views`);
    
    views.forEach((view, index) => {
      if (view && view.webContents && !view.webContents.isDestroyed()) {
        this.sendKeyToView(view, randomKey, 500);
      }
    });
    
    // Schedule next movement
    const nextMovementTimeout = setTimeout(() => {
      if (this.randomMovementActive) {
        this.startRandomMovements(views);
      }
    }, 1000 + Math.random() * 1000); // Random interval between 1-2 seconds
    
    this.movementTimeouts.push(nextMovementTimeout);
  }

  /**
   * Stop random movements
   */
  stopRandomMovements() {
    this.randomMovementActive = false;
    
    // Clear all movement timeouts
    this.movementTimeouts.forEach(timeout => clearTimeout(timeout));
    this.movementTimeouts = [];
    
    console.log('Random movements stopped');
  }

  /**
   * Macro 5: Auto Drop (Space on Hosts then Players)
   */
  executeAutoDrop(views) {
    console.log(`Executing Auto Drop on ${views.length} views`);

    // Separate views into hosts and players
    const hosts = views.filter(view => view.viewType === 'host');
    const players = views.filter(view => view.viewType === 'player');
    
    console.log(`Auto Drop: ${hosts.length} hosts, ${players.length} players`);

    // Execute Space on hosts first
    hosts.forEach((view, index) => {
      if (!view || !view.webContents || view.webContents.isDestroyed()) {
        console.warn(`Host view ${index + 1} is invalid, skipping`);
        return;
      }

      console.log(`Sending Space key to host view ${index + 1}`);
      this.sendKeyToView(view, 'space', 100).then(() => {
        console.log(`Auto Drop completed on host view ${index + 1}`);
      });
    });

    // After 300ms, execute Space on players
    setTimeout(() => {
      players.forEach((view, index) => {
        if (!view || !view.webContents || view.webContents.isDestroyed()) {
          console.warn(`Player view ${index + 1} is invalid, skipping`);
          return;
        }

        console.log(`Sending Space key to player view ${index + 1}`);
        this.sendKeyToView(view, 'space', 100).then(() => {
          console.log(`Auto Drop completed on player view ${index + 1}`);
        });
      });
    }, 300);
  }

  /**
   * Macro 6: AFK Host Toggle
   */
  toggleAfkHost(views) {
    const hosts = views.filter(view => view.viewType === 'host');
    
    if (hosts.length === 0) {
      console.log('No hosts found for AFK Host macro');
      return;
    }
    
    this.afkHostActive = !this.afkHostActive;
    
    // Update visual status
    if (this.mainWindow.updateControlBarMacroStatus) {
      this.mainWindow.updateControlBarMacroStatus(6, this.afkHostActive);
    }
    
    if (this.afkHostActive) {
      console.log(`Starting AFK Host on ${hosts.length} hosts`);
      this.startAfkHost(hosts);
    } else {
      console.log('Stopping AFK Host');
      this.stopAfkHost();
    }
  }

  /**
   * Start AFK Host movements
   */
  startAfkHost(hosts) {
    if (!this.afkHostActive) return;
    
    const keys = ['w', 'a', 's', 'd', 'f'];
    let keyIndex = 0;
    
    const executeNextKey = () => {
      if (!this.afkHostActive) return;
      
      const currentKey = keys[keyIndex];
      console.log(`AFK Host: Executing ${currentKey} on ${hosts.length} hosts`);
      
      hosts.forEach((view, index) => {
        if (view && view.webContents && !view.webContents.isDestroyed()) {
          this.sendKeyToView(view, currentKey, 550);
        }
      });
      
      keyIndex = (keyIndex + 1) % keys.length;
      
      // Schedule next key after 2 seconds
      this.afkHostTimeoutId = setTimeout(executeNextKey, 2000);
    };
    
    executeNextKey();
  }

  /**
   * Stop AFK Host
   */
  stopAfkHost() {
    this.afkHostActive = false;
    
    if (this.afkHostTimeoutId) {
      clearTimeout(this.afkHostTimeoutId);
      this.afkHostTimeoutId = null;
    }
  }

  /**
   * Macro 7: AFK Player Toggle
   */
  toggleAfkPlayer(views) {
    const players = views.filter(view => view.viewType === 'player');
    
    if (players.length === 0) {
      console.log('No players found for AFK Player macro');
      return;
    }
    
    this.afkPlayerActive = !this.afkPlayerActive;
    
    // Update visual status
    if (this.mainWindow.updateControlBarMacroStatus) {
      this.mainWindow.updateControlBarMacroStatus(7, this.afkPlayerActive);
    }
    
    if (this.afkPlayerActive) {
      console.log(`Starting AFK Player on ${players.length} players`);
      this.startAfkPlayer(players);
    } else {
      console.log('Stopping AFK Player');
      this.stopAfkPlayer();
    }
  }

  /**
   * Start AFK Player movements
   */
  startAfkPlayer(players) {
    if (!this.afkPlayerActive) return;
    
    const keys = ['w', 'a', 's', 'd', 'f'];
    
    const executeRandomMovement = () => {
      if (!this.afkPlayerActive) return;
      
      const randomKey = keys[Math.floor(Math.random() * keys.length)];
      console.log(`AFK Player: Executing ${randomKey} on ${players.length} players`);
      
      players.forEach((view, index) => {
        if (view && view.webContents && !view.webContents.isDestroyed()) {
          this.sendKeyToView(view, randomKey, 550);
        }
      });
      
      // Schedule next movement after 1.6 seconds
      this.afkPlayerTimeoutId = setTimeout(executeRandomMovement, 1550);
    };
    
    executeRandomMovement();
  }

  /**
   * Stop AFK Player
   */
  stopAfkPlayer() {
    this.afkPlayerActive = false;
    
    if (this.afkPlayerTimeoutId) {
      clearTimeout(this.afkPlayerTimeoutId);
      this.afkPlayerTimeoutId = null;
    }
  }

  /**
   * Macro 8: AFK Host and Player Toggle
   */
  toggleAfkHostAndPlayer(views) {
    const hosts = views.filter(view => view.viewType === 'host');
    const players = views.filter(view => view.viewType === 'player');
    
    if (hosts.length === 0 && players.length === 0) {
      console.log('No hosts or players found for AFK Host+Player macro');
      return;
    }
    
    this.afkHostAndPlayerActive = !this.afkHostAndPlayerActive;
    
    // Update visual status
    if (this.mainWindow.updateControlBarMacroStatus) {
      this.mainWindow.updateControlBarMacroStatus(8, this.afkHostAndPlayerActive);
    }
    
    if (this.afkHostAndPlayerActive) {
      console.log(`Starting AFK Host+Player on ${hosts.length} hosts and ${players.length} players`);
      this.startAfkHostAndPlayer(hosts, players);
    } else {
      console.log('Stopping AFK Host+Player');
      this.stopAfkHostAndPlayer();
    }
  }

  /**
   * Start AFK Host and Player movements
   */
  startAfkHostAndPlayer(hosts, players) {
    if (!this.afkHostAndPlayerActive) return;
    
    // Start host movements
    if (hosts.length > 0) {
      this.startAfkHost(hosts);
    }
    
    // Start player movements
    if (players.length > 0) {
      this.startAfkPlayer(players);
    }
    
    // Start V key press for players every 3 seconds
    if (players.length > 0) {
      const vKeyInterval = setInterval(() => {
        if (!this.afkHostAndPlayerActive) {
          clearInterval(vKeyInterval);
          return;
        }
        
        players.forEach((view, index) => {
          if (view && view.webContents && !view.webContents.isDestroyed()) {
            this.sendKeyToView(view, 'v', 100);
          }
        });
      }, 3000);
      
      this.vKeyPressIntervalIds.push(vKeyInterval);
    }
  }

  /**
   * Stop AFK Host and Player
   */
  stopAfkHostAndPlayer() {
    this.afkHostAndPlayerActive = false;
    
    // Stop host movements
    this.stopAfkHost();
    
    // Stop player movements
    this.stopAfkPlayer();
    
    // Clear V key intervals
    this.vKeyPressIntervalIds.forEach(interval => clearInterval(interval));
    this.vKeyPressIntervalIds = [];
  }

  /**
   * Enhanced Anti-AFK System for Cloud Gaming
   * Prevents players from being kicked for inactivity
   */

  /**
   * Start Enhanced Anti-AFK System
   * ENHANCED: Ensures ALL 98 browsers stay active
   */
  startAntiAfk(config = {}) {
    // Merge config with defaults
    this.antiAfkConfig = { ...this.antiAfkConfig, ...config };
    
    // CRITICAL: Validate and enforce minimum frequency to prevent system overload
    const MIN_FREQUENCY = 1; // Minimum 1ms as requested - EXTREME CAUTION ADVISED
    if (this.antiAfkConfig.frequency < MIN_FREQUENCY) {
      console.warn(`⚠️ Frequency ${this.antiAfkConfig.frequency}ms is too low! Enforcing minimum ${MIN_FREQUENCY}ms.`);
      this.antiAfkConfig.frequency = MIN_FREQUENCY;
    }
    
    // WARNING: Frequencies below 50ms may cause system instability
    if (this.antiAfkConfig.frequency < 50) {
      console.warn(`🚨 WARNING: Frequency ${this.antiAfkConfig.frequency}ms is extremely low and may cause system instability!`);
    }
    
    if (this.antiAfkActive) {
      console.log('Anti-AFK already running, stopping first...');
      this.stopAntiAfk();
    }

    const targetViews = this.getReliableTargetViews();
    const totalViews = this.mainWindow ? this.mainWindow.views.length : 0;
    
    if (targetViews.length === 0) {
      console.error('❌ No valid views for Anti-AFK system');
      return false;
    }

    // CRITICAL: Ensure we're targeting enough views for 98 browser setup
    if (totalViews >= 90 && targetViews.length < totalViews * 0.9) {
      console.error(`🚨 CRITICAL: Anti-AFK targeting only ${targetViews.length}/${totalViews} views! This may leave browsers inactive.`);
    }

    this.antiAfkActive = true;
    console.log(`🎮 Starting Enhanced Anti-AFK on ${targetViews.length}/${totalViews} views`);
    console.log(`⚙️ Frequency: ${this.antiAfkConfig.frequency}ms`);
    console.log(`🎯 Actions: Look=${this.antiAfkConfig.actions.look}, Movement=${this.antiAfkConfig.actions.movement}, Actions=${this.antiAfkConfig.actions.actions}`);

    // ENHANCED: Log view distribution for debugging
    const viewTypes = {};
    targetViews.forEach(view => {
      const type = view.viewType || 'unknown';
      viewTypes[type] = (viewTypes[type] || 0) + 1;
    });
    console.log(`📊 View types: ${Object.entries(viewTypes).map(([type, count]) => `${type}:${count}`).join(', ')}`);

    // Start different anti-AFK routines
    if (this.antiAfkConfig.actions.look) {
      this.startLookMovements(targetViews);
    }
    
    if (this.antiAfkConfig.actions.movement) {
      this.startMovementAntiAfk(targetViews);
    }
    
    if (this.antiAfkConfig.actions.actions) {
      this.startActionAntiAfk(targetViews);
    }

    // Keep windows active
    this.startWindowActivation(targetViews);

    // ENHANCED: Periodic validation to ensure all views remain active
    this.startViewValidation();

    return true;
  }

  /**
   * Stop Enhanced Anti-AFK System
   */
  stopAntiAfk() {
    this.antiAfkActive = false;
    
    // Clear all intervals
    this.antiAfkIntervals.forEach(interval => clearInterval(interval));
    this.antiAfkIntervals = [];
    
    console.log('🛑 Enhanced Anti-AFK system stopped');
  }

  /**
   * Periodic validation to ensure all views remain active
   * ENHANCED: Monitors all 98 browsers for activity
   */
  startViewValidation() {
    const validationInterval = setInterval(() => {
      if (!this.antiAfkActive) {
        clearInterval(validationInterval);
        return;
      }

      const currentViews = this.getReliableTargetViews();
      const totalViews = this.mainWindow ? this.mainWindow.views.length : 0;
      
      // Log periodic status
      console.log(`🔍 Anti-AFK Status Check: ${currentViews.length}/${totalViews} views active`);
      
      // CRITICAL: Alert if view count drops significantly
      if (totalViews >= 90 && currentViews.length < totalViews * 0.8) {
        console.error(`🚨 ALERT: Anti-AFK view count dropped to ${currentViews.length}/${totalViews}! Some browsers may become inactive.`);
        
        // Try to refresh the view list
        setTimeout(() => {
          const refreshedViews = this.getReliableTargetViews();
          console.log(`🔄 After refresh: ${refreshedViews.length}/${totalViews} views available`);
        }, 1000);
      }

      // Update statistics for UI
      if (this.mainWindow && this.mainWindow.macroWindow && !this.mainWindow.macroWindow.isDestroyed()) {
        this.mainWindow.macroWindow.webContents.send('anti-afk-stats', {
          activeViews: currentViews.length,
          totalViews: totalViews,
          coverage: totalViews > 0 ? Math.round((currentViews.length / totalViews) * 100) : 0
        });
      }

    }, 30000); // Check every 30 seconds

    this.antiAfkIntervals.push(validationInterval);
  }

  /**
   * Start Look Movements (Mouse simulation)
   * ENHANCED: Added safeguards to prevent system overload
   */
  startLookMovements(views) {
    // Use configured frequency (can be as low as 1ms)
    const safeFrequency = Math.max(this.antiAfkConfig.frequency, 1); // Minimum 1ms as requested
    
    const lookInterval = setInterval(() => {
      if (!this.antiAfkActive) {
        clearInterval(lookInterval);
        return;
      }

      try {
        views.forEach((view, index) => {
          if (!view || !view.webContents || view.webContents.isDestroyed()) return;

          try {
            // Generate subtle mouse movements
            const movements = this.generateLookMovements();
            
            movements.forEach((movement, i) => {
              setTimeout(() => {
                if (view.webContents && !view.webContents.isDestroyed()) {
                  try {
                    view.webContents.sendInputEvent({
                      type: 'mouseMove',
                      x: movement.x,
                      y: movement.y
                    });
                  } catch (error) {
                    console.error(`Error in mouse movement for view ${view.viewIndex || index}:`, error);
                  }
                }
              }, i * 50); // Spread movements over time
            });
          } catch (error) {
            console.error(`Error generating look movements for view ${view.viewIndex || index}:`, error);
          }
        });
      } catch (error) {
        console.error('Error in look movements interval:', error);
      }
    }, safeFrequency);

    this.antiAfkIntervals.push(lookInterval);
  }

  /**
   * Generate look movements (left, right, up, down)
   */
  generateLookMovements() {
    const intensity = this.antiAfkConfig.intensity;
    const baseMovement = intensity === 'high' ? 20 : intensity === 'medium' ? 10 : 5;
    
    const directions = [
      { x: baseMovement, y: 0 },      // Right
      { x: -baseMovement, y: 0 },     // Left  
      { x: 0, y: -baseMovement },     // Up
      { x: 0, y: baseMovement },      // Down
      { x: baseMovement/2, y: baseMovement/2 },   // Diagonal
      { x: -baseMovement/2, y: -baseMovement/2 }  // Diagonal
    ];

    // Return 2-4 random movements
    const numMovements = Math.floor(Math.random() * 3) + 2;
    const selectedMovements = [];
    
    for (let i = 0; i < numMovements; i++) {
      const randomDirection = directions[Math.floor(Math.random() * directions.length)];
      selectedMovements.push(randomDirection);
    }

    return selectedMovements;
  }

  /**
   * Start Movement Anti-AFK (WASD keys)
   * ENHANCED: Added safeguards to prevent system overload
   */
  startMovementAntiAfk(views) {
    // Use configured frequency for movement keys
    const safeFrequency = Math.max(this.antiAfkConfig.frequency, 1); // Minimum 1ms as requested
    
    const movementInterval = setInterval(() => {
      if (!this.antiAfkActive) {
        clearInterval(movementInterval);
        return;
      }

      try {
        const movementKeys = ['w', 'a', 's', 'd'];
        const randomKey = movementKeys[Math.floor(Math.random() * movementKeys.length)];
        const duration = Math.random() * 200 + 100; // 100-300ms

        views.forEach((view, index) => {
          if (!view || !view.webContents || view.webContents.isDestroyed()) return;

          // Add error handling for each sendKeyToView call
          this.sendKeyToView(view, randomKey, duration).catch(error => {
            console.error(`Error in movement Anti-AFK for view ${view.viewIndex || index}:`, error);
          });
        });
      } catch (error) {
        console.error('Error in movement Anti-AFK interval:', error);
      }

    }, safeFrequency);

    this.antiAfkIntervals.push(movementInterval);
  }

  /**
   * Start Action Anti-AFK (Shoot, Jump, F key)
   * ENHANCED: Added safeguards to prevent system overload
   */
  startActionAntiAfk(views) {
    // Use configured frequency for action keys
    const safeFrequency = Math.max(this.antiAfkConfig.frequency, 1); // Minimum 1ms as requested
    
    const actionInterval = setInterval(() => {
      if (!this.antiAfkActive) {
        clearInterval(actionInterval);
        return;
      }

      try {
        // Action keys for cloud gaming - ONLY ALLOWED KEYS
        const actionKeys = [
          'space',    // Jump
          'f'         // Interact/Use
        ];

        // Mouse actions
        const mouseActions = [
          { type: 'mouseDown', button: 'left' },   // Shoot/Click
          { type: 'mouseDown', button: 'right' },  // Aim/Right click
        ];

        // Randomly choose keyboard or mouse action
        if (Math.random() > 0.7) {
          // Mouse action (30% chance)
          const action = mouseActions[Math.floor(Math.random() * mouseActions.length)];
          
          views.forEach((view, index) => {
            if (!view || !view.webContents || view.webContents.isDestroyed()) return;

            try {
              view.webContents.sendInputEvent(action);
              
              // Release mouse button after short duration
              setTimeout(() => {
                if (view.webContents && !view.webContents.isDestroyed()) {
                  try {
                    view.webContents.sendInputEvent({
                      type: 'mouseUp',
                      button: action.button
                    });
                  } catch (error) {
                    console.error(`Error releasing mouse button for view ${view.viewIndex || index}:`, error);
                  }
                }
              }, 50);
            } catch (error) {
              console.error(`Error in mouse action Anti-AFK for view ${view.viewIndex || index}:`, error);
            }
          });
        } else {
          // Keyboard action (70% chance)
          const randomKey = actionKeys[Math.floor(Math.random() * actionKeys.length)];
          const duration = Math.random() * 150 + 50; // 50-200ms

          views.forEach((view, index) => {
            if (!view || !view.webContents || view.webContents.isDestroyed()) return;

            // Add error handling for each sendKeyToView call
            this.sendKeyToView(view, randomKey, duration).catch(error => {
              console.error(`Error in keyboard action Anti-AFK for view ${view.viewIndex || index}:`, error);
            });
          });
        }
      } catch (error) {
        console.error('Error in action Anti-AFK interval:', error);
      }

    }, safeFrequency);

    this.antiAfkIntervals.push(actionInterval);
  }

  /**
   * Keep windows active to prevent cloud gaming timeouts
   */
  startWindowActivation(views) {
    const activationInterval = setInterval(() => {
      if (!this.antiAfkActive) {
        clearInterval(activationInterval);
        return;
      }

      views.forEach((view, index) => {
        if (!view || !view.webContents || view.webContents.isDestroyed()) return;

        try {
          // Keep window active by simulating minimal activity
          view.webContents.executeJavaScript(`
            // Prevent idle detection
            if (typeof window.lastActivity === 'undefined') {
              window.lastActivity = Date.now();
            }
            window.lastActivity = Date.now();
            
            // Simulate user presence
            document.dispatchEvent(new Event('mousemove'));
            document.dispatchEvent(new Event('keypress'));
          `).catch(() => {}); // Ignore errors
          
        } catch (error) {
          // Ignore errors for destroyed views
        }
      });

    }, 30000); // Every 30 seconds

    this.antiAfkIntervals.push(activationInterval);
  }

  /**
   * Configure Anti-AFK settings
   */
  configureAntiAfk(config) {
    this.antiAfkConfig = { ...this.antiAfkConfig, ...config };
    
    // Restart if currently running
    if (this.antiAfkActive) {
      console.log('🔄 Restarting Anti-AFK with new configuration...');
      this.stopAntiAfk();
      setTimeout(() => {
        this.startAntiAfk();
      }, 1000);
    }
  }

  /**
   * Get Anti-AFK status
   */
  getAntiAfkStatus() {
    return {
      active: this.antiAfkActive,
      config: this.antiAfkConfig,
      activeIntervals: this.antiAfkIntervals.length,
      targetViews: this.antiAfkActive ? this.getReliableTargetViews().length : 0
    };
  }

  /**
   * Enhanced macro execution with anti-AFK integration
   */
  executeEnhancedMacro(macroId, gameMode, antiAfkConfig = null) {
    // Execute regular macro
    this.executeMacro(macroId, gameMode);
    
    // Start anti-AFK if requested
    if (antiAfkConfig) {
      this.startAntiAfk(antiAfkConfig);
    }
  }

  /**
   * Clean up all active macros including anti-AFK
   */
  cleanup() {
    this.stopRandomMovements();
    this.stopAfkHost();
    this.stopAfkPlayer();
    this.stopAfkHostAndPlayer();
    this.stopAntiAfk();
  }
}

module.exports = MacroManager;