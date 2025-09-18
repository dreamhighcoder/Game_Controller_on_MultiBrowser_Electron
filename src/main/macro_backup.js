/**
 * Macro management module for the application
 * Contains all available macros and management methods
 */

class MacroManager {
  constructor(mainWindow) {
    this.mainWindow = mainWindow;
    this.randomMovementActive = false;
    this.centralMovementController = {
      isRunning: false,
      currentSequence: [],
      currentIndex: 0,
      lastDirection: null,
      recentMoves: [],
      timeoutIds: []
    };
    this.randomMovementTimeouts = [];
    this.randomMovementIntervalId = null;
    this.afkHostActive = false;
    this.afkHostTimeoutId = null;
    this.afkPlayerActive = false;
    this.afkPlayerTimeoutId = null;
    this.vKeyPressIntervalIds = [];
    this.mouseClickIntervalIds = [];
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
   * This method ensures all valid views are included, regardless of sync state
   */
  getReliableTargetViews() {
    if (!this.mainWindow || !this.mainWindow.views) {
      console.warn("No main window or views available");
      return [];
    }

    // First, try to get synchronized views
    const synchronizedViews = this.mainWindow.getAllSynchronizedViews();
    
    // If synchronized views exist and are valid, use them
    if (synchronizedViews && synchronizedViews.length > 0) {
      const validSyncViews = synchronizedViews.filter(view => 
        view && view.webContents && !view.webContents.isDestroyed()
      );
      
      if (validSyncViews.length > 0) {
        console.log(`Using ${validSyncViews.length} synchronized views`);
        return validSyncViews;
      }
    }

    // Fallback: get ALL valid views (this ensures no view is missed)
    const allValidViews = this.mainWindow.views.filter(view => {
      if (!view) return false;
      if (!view.webContents) return false;
      if (view.webContents.isDestroyed()) return false;
      
      // Additional check: ensure the view is properly loaded
      try {
        // This will throw if the view is not ready
        view.webContents.getURL();
        return true;
      } catch (error) {
        console.warn(`View ${view.viewNumber || 'unknown'} not ready:`, error.message);
        return false;
      }
    });

    console.log(`Using ${allValidViews.length} valid views (fallback mode)`);
    return allValidViews;
  }

  /**
   * Safely execute JavaScript in a view with proper error handling
   */
  executeJavaScriptSafely(view, script, description = 'macro') {
    if (!view || !view.webContents || view.webContents.isDestroyed()) {
      console.warn(`Cannot execute ${description}: view is invalid or destroyed`);
      return Promise.resolve(false);
    }

    return view.webContents.executeJavaScript(script)
      .then(result => {
        console.log(`${description} executed successfully on view ${view.viewNumber || 'unknown'}`);
        return result;
      })
      .catch(error => {
        console.error(`Failed to execute ${description} on view ${view.viewNumber || 'unknown'}:`, error);
        return false;
      });
  }

  /**
   * Macro 1: Multi-Search (Press R)
   */
  executeMultiSearch(views) {
    console.log(`Executing Multi-Search on ${views.length} views`);
    
    views.forEach((view, index) => {
      if (!view || !view.webContents || view.webContents.isDestroyed()) {
        console.warn(`View ${index + 1} is invalid, skipping`);
        return;
      }

      try {
        console.log(`Sending R key to view ${index + 1}`);
        
        // Send keyDown event for 'R' key
        view.webContents.sendInputEvent({
          type: 'keyDown',
          code: 'r'
        });
        
        // Release key after 100ms
        setTimeout(() => {
          if (view.webContents && !view.webContents.isDestroyed()) {
            view.webContents.sendInputEvent({
              type: 'keyUp',
              code: 'r'
            });
            console.log(`Multi-Search macro completed on view ${index + 1}`);
          }
        }, 100);
        
      } catch (error) {
        console.error(`Error executing Multi-Search on view ${index + 1}:`, error);
      }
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

      try {
        console.log(`Starting Abandon Next sequence on view ${index + 1}`);
        
        // Step 1: Press Escape
        view.webContents.sendInputEvent({
          type: 'keyDown',
          code: 'Escape'
        });
        
        setTimeout(() => {
          view.webContents.sendInputEvent({
            type: 'keyUp',
            code: 'Escape'
          });
          console.log(`Escape completed on view ${index + 1}`);
          
          // Step 2: First Tab after 500ms
          setTimeout(() => {
            view.webContents.sendInputEvent({
              type: 'keyDown',
              code: 'Tab'
            });
            
            setTimeout(() => {
              view.webContents.sendInputEvent({
                type: 'keyUp',
                code: 'Tab'
              });
              console.log(`First Tab completed on view ${index + 1}`);
              
              // Step 3: Second Tab after 200ms
              setTimeout(() => {
                view.webContents.sendInputEvent({
                  type: 'keyDown',
                  code: 'Tab'
                });
                
                setTimeout(() => {
                  view.webContents.sendInputEvent({
                    type: 'keyUp',
                    code: 'Tab'
                  });
                  console.log(`Second Tab completed on view ${index + 1}`);
                  
                  // Step 4: Enter after 200ms
                  setTimeout(() => {
                    view.webContents.sendInputEvent({
                      type: 'keyDown',
                      code: 'Return'
                    });
                    
                    setTimeout(() => {
                      view.webContents.sendInputEvent({
                        type: 'keyUp',
                        code: 'Return'
                      });
                      console.log(`Abandon Next sequence completed on view ${index + 1}`);
                    }, 100);
                  }, 200);
                }, 100);
              }, 200);
            }, 100);
          }, 500);
        }, 100);
        
      } catch (error) {
        console.error(`Error executing Abandon Next on view ${index + 1}:`, error);
      }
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

      try {
        console.log(`Sending F11 key to view ${index + 1}`);
        
        // Send keyDown event for F11
        view.webContents.sendInputEvent({
          type: 'keyDown',
          code: 'F11'
        });
        
        // Release key after 100ms
        setTimeout(() => {
          if (view.webContents && !view.webContents.isDestroyed()) {
            view.webContents.sendInputEvent({
              type: 'keyUp',
              code: 'F11'
            });
            console.log(`Fullscreen macro completed on view ${index + 1}`);
          }
        }, 100);
        
      } catch (error) {
        console.error(`Error executing Fullscreen on view ${index + 1}:`, error);
      }
    });
  }

  /**
   * Macro 4: Random Movements (Toggle)
   */
  toggleRandomMovements() {
    // Toggle macro state
    this.randomMovementActive = !this.randomMovementActive;
    
    // Update visual status in control bar
    this.mainWindow.updateControlBarMacroStatus(4, this.randomMovementActive);
    
    if (this.randomMovementActive) {
      // Get reliable target views for movement
      const targetViews = this.getReliableTargetViews();
      
      // Reset state if no valid views
      if (targetViews.length === 0) {
        console.log('No valid views available for random movements');
        this.randomMovementActive = false;
        this.mainWindow.updateControlBarMacroStatus(4, false);
        return;
      }
      
      console.log(`Starting random movements on ${targetViews.length} views`);
      
      // Initialize central controller
      this.centralMovementController.isRunning = true;
      this.centralMovementController.currentIndex = 0;
      this.centralMovementController.lastDirection = null;
      this.centralMovementController.recentMoves = [];
      
      // Start movement sequence
      this.startCentralMovementSequence();
      
      console.log('Starting synchronized random movements');
    } else {
      // Disable macro flag
      this.randomMovementActive = false;
      
      // Stop all synchronized movements
      this.stopAllSynchronizedMovements();
      
      console.log('Stopping random movements');
    }
  }

  /**
   * Stop all random movements
   */
  stopRandomMovements() {
    console.log('Stopping random movements');
    
    // Disable macro flag
    this.randomMovementActive = false;
    
    // Stop all synchronized movements
    this.stopAllSynchronizedMovements();
    
    console.log('All random movements stopped successfully');
  }

  /**
   * Stop all synchronized movements
   */
  stopAllSynchronizedMovements() {
    console.log('Stopping all synchronized movements');
    
    // Stop central controller
    this.centralMovementController.isRunning = false;
    
    // Clean all central timeouts
    if (this.centralMovementController.timeoutIds.length > 0) {
      this.centralMovementController.timeoutIds.forEach(id => clearTimeout(id));
      this.centralMovementController.timeoutIds = [];
    }
    
    // Clean other timeouts and intervals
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
    
    // Release all keys in each view
    const synchronizedViews = this.mainWindow.getAllSynchronizedViews();
    synchronizedViews.forEach(view => {
      if (view.webContents && !view.webContents.isDestroyed()) {
        view.webContents.executeJavaScript(`
          if (typeof window.clearRandomMovements === 'function') {
            window.clearRandomMovements();
          }
        `).catch(() => {});
      }
    });
    
    // Release all keys in each view
    this.mainWindow.views.forEach(view => this.mainWindow.releaseAllKeysInView(view));
  }

  /**
   * Start central movement sequence
   */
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

  /**
   * Execute initial jump sequence
   */
  executeJumpSequence(jumpIndex) {
    if (!this.randomMovementActive || !this.centralMovementController.isRunning) {
      return;
    }
    
    console.log(`Executing jump ${jumpIndex+1}/3`);
    
    // Get all synchronized views
    const synchronizedViews = this.mainWindow.getAllSynchronizedViews();
    
    // Execute jump on all views with simplified approach
    synchronizedViews.forEach(view => {
      if (view.webContents && !view.webContents.isDestroyed()) {
        view.webContents.executeJavaScript(`
          (function() {
            try {
              window.pressKey(' ');
              setTimeout(() => {
                window.releaseKey(' ');
              }, 100);
            } catch (error) {
              console.error('Error executing jump:', error);
            }
          })();
        `).catch(err => {
          console.error(`Error executing jump in view ${view.viewNumber}:`, err);
        });
      }
    });
    
    // Continue with next jump or pass to movements
    if (jumpIndex < 2) {
      // Wait 1000ms before next jump
      const nextJumpId = setTimeout(() => {
        this.executeJumpSequence(jumpIndex + 1);
      }, 1000);
      
      this.centralMovementController.timeoutIds.push(nextJumpId);
    } else {
      // Pass to movements after 3 jumps
      const startMovementsId = setTimeout(() => {
        this.executeRandomMovement();
      }, 1000);
      
      this.centralMovementController.timeoutIds.push(startMovementsId);
    }
  }

  /**
   * Execute random movement
   */
  executeRandomMovement() {
    if (!this.randomMovementActive || !this.centralMovementController.isRunning) {
      return;
    }
    
    // Get reliable target views for movement
    const targetViews = this.getReliableTargetViews();
    
    // Possible directions (in QWERTY: WASD + F)
    const directions = [
      ['w'],      // Front
      ['a'],      // Left
      ['s'],      // Back
      ['d'],      // Right
      ['w', 'a'], // Diagonal front-left
      ['w', 'd'], // Diagonal front-right
      ['s', 'a'], // Diagonal back-left
      ['s', 'd'], // Diagonal back-right
      ['w', 'f'], // Front + F
      ['a', 'f'], // Left + F
      ['s', 'f'], // Back + F
      ['d', 'f'], // Right + F
      ['w', 'a', 'f'], // Diagonal front-left + F
      ['w', 'd', 'f'], // Diagonal front-right + F
      ['s', 'a', 'f'], // Diagonal back-left + F
      ['s', 'd', 'f']  // Diagonal back-right + F
    ];
    
    const maxRecentMoves = 5;
    
    try {
      // 1. Choose a random direction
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
      
      // 2. Reduce probability of replacing 'w' with 's' to 20% only
      if (directionKeys.includes('w') && Math.random() < 0.2) {
        directionKeys = ['s'];
      }
      
      // Determine movement duration (between 500ms and 1750ms)
      let duration = Math.floor(Math.random() * 1250 + 500);
      
      // Execute movement on all synchronized views
      this.executeDirectMovement(synchronizedViews, directionKeys, duration);
      
      // Update movement history
      this.centralMovementController.recentMoves.push(directionKeys);
      if (this.centralMovementController.recentMoves.length > maxRecentMoves) {
        this.centralMovementController.recentMoves.shift();
      }
      
      this.centralMovementController.lastDirection = directionKeys;
      
      // Schedule next movement with random delay
      const nextDelay = duration + Math.floor(Math.random() * 500 + 500);
      const nextMovementId = setTimeout(() => {
        this.executeRandomMovement();
      }, nextDelay);
      
      this.centralMovementController.timeoutIds.push(nextMovementId);
      
    } catch (error) {
      console.error('Error in central random movement:', error);
      
      // In case of error, try to continue after delay
      const errorRecoveryId = setTimeout(() => {
        this.executeRandomMovement();
      }, 2000);
      
      this.centralMovementController.timeoutIds.push(errorRecoveryId);
    }
  }

  /**
   * Execute direct movement (fallback)
   */
  executeDirectMovement(views, keys, duration) {
    console.log(`Executing movement: ${keys.join('+')} for ${duration}ms`);
    
    views.forEach(view => {
      if (view.webContents && !view.webContents.isDestroyed()) {
        try {
          // Send keyboard events directly via IPC
          keys.forEach(key => {
            view.webContents.sendInputEvent({
              type: 'keyDown',
              keyCode: key === ' ' ? 32 : key.toUpperCase().charCodeAt(0)
            });
          });
          
          // Release after delay
          setTimeout(() => {
            keys.forEach(key => {
              view.webContents.sendInputEvent({
                type: 'keyUp',
                keyCode: key === ' ' ? 32 : key.toUpperCase().charCodeAt(0)
              });
            });
          }, duration);
          
        } catch (error) {
          console.log(`Fallback: Direct execution for view ${view.viewNumber}`);
          
          // Fallback: execute via JavaScript
          const keyPressScript = keys.map(key => `window.pressKey('${key}');`).join('\n');
          const keyReleaseScript = keys.map(key => `window.releaseKey('${key}');`).join('\n');
          
          view.webContents.executeJavaScript(`
            (function() {
              try {
                ${keyPressScript}
                setTimeout(() => {
                  ${keyReleaseScript}
                }, ${duration});
              } catch (error) {
                console.error('Error in fallback movement:', error);
              }
            })();
          `).catch(err => {
            console.error(`Error executing fallback movement in view ${view.viewNumber}:`, err);
          });
        }
      }
    });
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

      try {
        console.log(`Sending Space key to host view ${index + 1}`);
        
        view.webContents.sendInputEvent({
          type: 'keyDown',
          keyCode: 'space'
        });
        
        setTimeout(() => {
          if (view.webContents && !view.webContents.isDestroyed()) {
            view.webContents.sendInputEvent({
              type: 'keyUp',
              keyCode: 'space'
            });
            console.log(`Auto Drop completed on host view ${index + 1}`);
          }
        }, 100);
        
      } catch (error) {
        console.error(`Error executing Auto Drop on host view ${index + 1}:`, error);
      }
    });

    // After 0.3 second (300ms), execute Space on players
    setTimeout(() => {
      players.forEach((view, index) => {
        if (!view || !view.webContents || view.webContents.isDestroyed()) {
          console.warn(`Player view ${index + 1} is invalid, skipping`);
          return;
        }

        try {
          console.log(`Sending Space key to player view ${index + 1}`);
          
          view.webContents.sendInputEvent({
            type: 'keyDown',
            keyCode: 'space'
          });
          
          setTimeout(() => {
            if (view.webContents && !view.webContents.isDestroyed()) {
              view.webContents.sendInputEvent({
                type: 'keyUp',
                keyCode: 'space'
              });
              console.log(`Auto Drop completed on player view ${index + 1}`);
            }
          }, 100);
          
        } catch (error) {
          console.error(`Error executing Auto Drop on player view ${index + 1}:`, error);
        }
      });
    }, 300);
  }

  /**
   * Macro 6: AFK Host (Movement on Hosts)
   * Execute a sequence of key presses ZQSD in order then DSQZ in reverse order
   * Each key is held for 1 second with a 2 second pause between each key
   */
  toggleAfkHost(views) {
    const hosts = views.filter(view => view.viewType === 'host');
    
    if (hosts.length === 0) {
      console.log('No visible hosts to execute AFK Host macro');
      return;
    }
    
    // Check if macro is already active
    if (this.afkHostActive) {
      this.afkHostActive = false;
      
      // Update visual status
      this.mainWindow.updateControlBarMacroStatus(6, false);
      
      // Stop timeouts
      if (this.afkHostTimeoutId) {
        clearTimeout(this.afkHostTimeoutId);
        this.afkHostTimeoutId = null;
      }
      
      // Function to execute key sequence
      const executeKeySequence = (keyIndex) => {
        if (!this.afkHostActive) return;
        
        const keys = ['w', 'a', 's', 'd', 'f'];
        if (keyIndex >= keys.length) {
          // Restart sequence
          executeKeySequence(0);
          return;
        }
        
        const currentKey = keys[keyIndex];
        
        hosts.forEach(view => {
          if (view.webContents) {
            view.webContents.executeJavaScript(`
              (function() {
                try {
                  window.pressKey('${currentKey}');
                  setTimeout(() => {
                    window.releaseKey('${currentKey}');
                    console.log('AFK Host: ${currentKey} released');
                  }, 550);
                } catch (error) {
                  console.error('Error in AFK Host movement:', error);
                }
              })();
            `).catch(err => console.error('Failed to execute AFK Host movement:', err));
          }
        });
        
        // Move to next key after 2 seconds pause
        this.afkHostTimeoutId = setTimeout(() => {
          executeKeySequence(keyIndex + 1);
        }, 2000);
      };
      
      // Start key sequence
      executeKeySequence(0);
      
      console.log('Starting AFK movements on hosts');
    } else {
      // Stop timeouts
      if (this.afkHostTimeoutId) {
        clearTimeout(this.afkHostTimeoutId);
        this.afkHostTimeoutId = null;
      }
      
      // Release all keys in host views
      hosts.forEach(view => {
        if (view.webContents) {
          view.webContents.executeJavaScript(`
            (function() {
              try {
                ['w', 'a', 's', 'd', 'f'].forEach(key => {
                  window.releaseKey(key);
                });
              } catch (error) {
                console.error('Error releasing keys in AFK Host:', error);
              }
            })();
          `).catch(() => {});
        }
      });
      
      console.log('AFK Host: All keys released');
    }
  }

  /**
   * Macro 7: AFK Player (Movement on Players)
   * Execute random ZQSD touches for 0.6 seconds every 1 second
   * Record the last 4 movements and replay them in reverse order
   */
  toggleAfkPlayer(views) {
    const players = views.filter(view => view.viewType === 'player');
    
    if (players.length === 0) {
      console.log('No visible players to execute AFK Player macro');
      return;
    }
    
    // Check if macro is already active
    if (this.afkPlayerActive) {
      this.afkPlayerActive = false;
      
      // Update visual status
      this.mainWindow.updateControlBarMacroStatus(7, false);
      
      // Stop timeouts
      if (this.afkPlayerTimeoutId) {
        clearTimeout(this.afkPlayerTimeoutId);
        this.afkPlayerTimeoutId = null;
      }
      
      // Function to execute movement
      const executeAfkMovement = () => {
        if (!this.afkPlayerActive) return;
        
        // If we're in replay mode, use recorded movements in reverse order
        if (this.lastMoves && this.lastMoves.length > 0) {
          const replayMove = (index) => {
            if (index < 0 || !this.afkPlayerActive) {
              // Restart normal mode
              this.lastMoves = [];
              executeAfkMovement();
              return;
            }
            
            const move = this.lastMoves[index];
            
            players.forEach(view => {
              if (view.webContents) {
                view.webContents.executeJavaScript(`
                  (function() {
                    try {
                      window.pressKey('${move}');
                      setTimeout(() => {
                        window.releaseKey('${move}');
                        console.log('AFK Player Replay: ${move} released');
                      }, 550);
                    } catch (error) {
                      console.error('Error in AFK Player replay:', error);
                    }
                  })();
                `).catch(err => console.error('Failed to execute AFK Player replay:', err));
              }
            });
            
            // Move to next replay move after 1.6 seconds (0.6s press + 1s pause)
            this.afkPlayerTimeoutId = setTimeout(() => {
              replayMove(index - 1);
            }, 1550);
          };
          
          // Start replay of movements
          replayMove(this.lastMoves.length - 1);
        } else {
          // Normal mode: select random key
          const keys = ['w', 'a', 's', 'd', 'f'];
          const randomKey = keys[Math.floor(Math.random() * keys.length)];
          
          // Record movement for replay
          if (!this.lastMoves) this.lastMoves = [];
          this.lastMoves.push(randomKey);
          
          // Keep only last 4 movements
          if (this.lastMoves.length > 4) {
            this.lastMoves.shift();
          }
          
          players.forEach(view => {
            if (view.webContents) {
              view.webContents.executeJavaScript(`
                (function() {
                  try {
                    window.pressKey('${randomKey}');
                    setTimeout(() => {
                      window.releaseKey('${randomKey}');
                      console.log('AFK Player: Executing key', '${randomKey}', '- Recorded movements:', ${JSON.stringify(this.lastMoves)});
                    }, 550);
                  } catch (error) {
                    console.error('Error in AFK Player movement:', error);
                  }
                })();
              `).catch(err => console.error('Failed to execute AFK Player movement:', err));
            }
          });
          
          // Move to next movement after 1.6 seconds (0.6s press + 1s pause)
          this.afkPlayerTimeoutId = setTimeout(() => {
            executeAfkMovement();
          }, 1550);
          
          // If we have recorded 4 movements, switch to replay mode for next cycle
          if (this.lastMoves.length >= 4) {
            setTimeout(() => {
              if (this.afkPlayerActive) {
                executeAfkMovement();
              }
            }, 1550);
          }
        }
      };
      
      // Start movements
      executeAfkMovement();
      
      console.log('Starting AFK movements on players');
    } else {
      // Stop timeouts
      if (this.afkPlayerTimeoutId) {
        clearTimeout(this.afkPlayerTimeoutId);
        this.afkPlayerTimeoutId = null;
      }
      
      // Release all keys in player views
      players.forEach(view => {
        if (view.webContents) {
          view.webContents.executeJavaScript(`
            (function() {
              try {
                ['w', 'a', 's', 'd', 'f'].forEach(key => {
                  window.releaseKey(key);
                });
              } catch (error) {
                console.error('Error releasing keys in AFK Player:', error);
              }
            })();
          `).catch(() => {});
        }
      });
      
      console.log('AFK Player: All keys released');
    }
  }

  /**
   * Macro 8: AFK Host and Player (Movement on Hosts and Players)
   * Execute a sequence of key presses ZQSD in order then DSQZ in reverse order
   * Each key is held for 1 second with a 2 second pause between each key
   * Press V every 3 seconds on players and automatically restart every 60 seconds
   */
  toggleAfkHostAndPlayer(views) {
    const hosts = views.filter(view => view.viewType === 'host');
    const players = views.filter(view => view.viewType === 'player');
    
    if (hosts.length === 0 && players.length === 0) {
      console.log('No visible hosts or players to execute AFK Host and Player macro');
      return;
    }
    
    // Check if macro is already active
    if (this.afkHostAndPlayerActive) {
      this.afkHostAndPlayerActive = false;
      
      // Update visual status
      this.mainWindow.updateControlBarMacroStatus(8, false);
      
      // Function to start macro functionality
      const startAfkFunctionality = () => {
        // Clean existing intervals to avoid duplicates on restart
        this.cleanupAfkHostAndPlayer();
        
        // Start periodic V key press only for players
        const vKeyInterval = setInterval(() => {
          if (!this.afkHostAndPlayerActive) {
            clearInterval(vKeyInterval);
            return;
          }
          
          players.forEach(view => {
            if (view.webContents) {
              view.webContents.executeJavaScript(`
                (function() {
                  try {
                    window.pressKey('v');
                    setTimeout(() => {
                      window.releaseKey('v');
                      console.log('AFK Host+Player: V released (player)');
                    }, 100);
                  } catch (error) {
                    console.error('Error in AFK Host+Player V press:', error);
                  }
                })();
              `).catch(err => console.error('Failed to execute AFK Host+Player V press:', err));
            }
          });
        }, 3000); // Repeat every 3 seconds
        
        // Function to execute key sequence
        const executeAfkMovement = () => {
          if (!this.afkHostAndPlayerActive) return;
          
          // Key sequence in order then reverse order
          const keys = ['w', 'a', 's', 'd', 'f'];
          let keyIndex = 0;
          
          const executeKeySequence = (keyIndex) => {
            if (!this.afkHostAndPlayerActive || keyIndex >= keys.length) {
              // Restart sequence
              setTimeout(() => {
                executeAfkMovement();
              }, 2000);
              return;
            }
            
            const currentKey = keys[keyIndex];
            
            // Execute on hosts
            hosts.forEach(view => {
              if (view.webContents) {
                view.webContents.executeJavaScript(`
                  (function() {
                    try {
                      window.pressKey('${currentKey}');
                      setTimeout(() => {
                        window.releaseKey('${currentKey}');
                        console.log('AFK Host and Player: ${currentKey} released');
                      }, 550);
                    } catch (error) {
                      console.error('Error in AFK Host and Player host movement:', error);
                    }
                  })();
                `).catch(err => console.error('Failed to execute AFK Host and Player host movement:', err));
              }
            });
            
            // Execute on players
            players.forEach(view => {
              if (view.webContents) {
                view.webContents.executeJavaScript(`
                  (function() {
                    try {
                      window.pressKey('${currentKey}');
                      setTimeout(() => {
                        window.releaseKey('${currentKey}');
                        console.log('AFK Host and Player: ${currentKey} released');
                      }, 550);
                    } catch (error) {
                      console.error('Error in AFK Host and Player player movement:', error);
                    }
                  })();
                `).catch(err => console.error('Failed to execute AFK Host and Player player movement:', err));
              }
            });
            
            // Move to next key after 2 seconds pause
            setTimeout(() => {
              executeKeySequence(keyIndex + 1);
            }, 2000);
          };
          
          // Start key sequence
          executeKeySequence(0);
        };
        
        // Start movements
        executeAfkMovement();
        
        // Configure automatic complete restart every 60 seconds
        this.afkHostAndPlayerRestartInterval = setInterval(() => {
          if (!this.afkHostAndPlayerActive) {
            clearInterval(this.afkHostAndPlayerRestartInterval);
            return;
          }
          
          // Stop all intervals and timers
          this.cleanupAfkHostAndPlayer();
          
          // Reset flags to simulate complete deactivation
          this.afkHostAndPlayerActive = false;
          
          // Release all keys in host and player views
          [...hosts, ...players].forEach(view => {
            if (view.webContents) {
              view.webContents.executeJavaScript(`
                (function() {
                  try {
                    ['w', 'a', 's', 'd', 'f', 'v'].forEach(key => {
                      window.releaseKey(key);
                    });
                  } catch (error) {
                    console.error('Error releasing keys in AFK Host and Player:', error);
                  }
                })();
              `).catch(() => {});
            }
          });
          
          // Simulate complete restart after short pause
          setTimeout(() => {
            // Reactivate flags
            this.afkHostAndPlayerActive = true;
            
            // Update visual status
            this.mainWindow.updateControlBarMacroStatus(8, true);
            
            // Restart all functionality
            startAfkFunctionality();
          }, 1000);
          
        }, 55000); // Complete restart every 60 seconds
        
        console.log('Automatic complete restart of AFK Host+Player macro (every 60 seconds)');
      };
      
      // Method to clean existing intervals and timeouts
      this.cleanupAfkHostAndPlayer = () => {
        // Stop timeouts
        if (this.afkHostAndPlayerTimeoutIds) {
          this.afkHostAndPlayerTimeoutIds.forEach(id => clearTimeout(id));
          this.afkHostAndPlayerTimeoutIds = [];
        }
        
        // Stop all V key press intervals
        if (this.vKeyPressIntervalIds) {
          this.vKeyPressIntervalIds.forEach(id => clearInterval(id));
          this.vKeyPressIntervalIds = [];
        }
        
        // Release all keys in host and player views
        [...hosts, ...players].forEach(view => {
          if (view.webContents) {
            view.webContents.executeJavaScript(`
              (function() {
                try {
                  ['w', 'a', 's', 'd', 'f', 'v'].forEach(key => {
                    window.releaseKey(key);
                  });
                } catch (error) {
                  console.error('Error releasing keys in AFK Host and Player cleanup:', error);
                }
              })();
            `).catch(() => {});
          }
        });
      };
      
      // Start AFK functionality
      startAfkFunctionality();
      
      console.log('Starting AFK movements on hosts and players');
    } else {
      // Stop timeouts
      if (this.afkHostAndPlayerTimeoutIds) {
        this.afkHostAndPlayerTimeoutIds.forEach(id => clearTimeout(id));
        this.afkHostAndPlayerTimeoutIds = [];
      }
      
      // Stop automatic complete restart interval
      if (this.afkHostAndPlayerRestartInterval) {
        clearInterval(this.afkHostAndPlayerRestartInterval);
        this.afkHostAndPlayerRestartInterval = null;
      }
      
      // Stop all V key press intervals
      if (this.vKeyPressIntervalIds) {
        this.vKeyPressIntervalIds.forEach(id => clearInterval(id));
        this.vKeyPressIntervalIds = [];
      }
      
      // Release all keys in host and player views
      [...hosts, ...players].forEach(view => {
        if (view.webContents) {
          view.webContents.executeJavaScript(`
            (function() {
              try {
                ['w', 'a', 's', 'd', 'f', 'v'].forEach(key => {
                  window.releaseKey(key);
                });
              } catch (error) {
                console.error('Error releasing keys in AFK Host and Player stop:', error);
              }
            })();
          `).catch(() => {});
        }
      });
      
      console.log('AFK Host and Player: All keys released');
    }
  }
}

module.exports = MacroManager; 