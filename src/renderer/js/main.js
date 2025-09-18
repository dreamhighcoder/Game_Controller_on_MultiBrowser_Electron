document.addEventListener('DOMContentLoaded', () => {
  // Interface elements
  const syncScrollToggle = document.getElementById('sync-scroll-toggle');
  const backBtn = document.getElementById('back-btn');
  const viewCountDisplay = document.getElementById('view-count-display');
  const macroBtn = document.getElementById('macro-btn');
  const macroStatus = document.getElementById('macro-status');

  // Application state
  let syncEnabled = true;
  let macroEnabled = false;
  
  // Update view counter when receiving information
  window.electronAPI.onUpdateViewCount((event, count) => {
    viewCountDisplay.textContent = `Views: ${count}`;
  });
  
  // Enable/disable scroll synchronization
  syncScrollToggle.addEventListener('click', () => {
    syncEnabled = !syncEnabled;
    
    if (syncEnabled) {
      syncScrollToggle.textContent = 'Disable Sync';
      syncScrollToggle.classList.remove('disabled');
    } else {
      syncScrollToggle.textContent = 'Enable Sync';
      syncScrollToggle.classList.add('disabled');
    }
    
    // Send synchronization state to main process
    // (this functionality should be added to the preloaded API)
  });
  
  // Handle macro button
  macroBtn.addEventListener('click', () => {
    macroEnabled = !macroEnabled;
    
    // Update interface
    if (macroEnabled) {
      macroBtn.classList.add('active');
      macroStatus.classList.add('active');
      macroStatus.textContent = 'ON';
    } else {
      macroBtn.classList.remove('active');
      macroStatus.classList.remove('active');
      macroStatus.textContent = 'OFF';
    }
    
    // Send command to main process
    window.electronAPI.toggleMacro(macroEnabled);
  });
  
  // Listen for macro state changes
  window.electronAPI.onMacroStatusChange((event, status) => {
    macroEnabled = status.enabled;
    
    // Update interface
    if (macroEnabled) {
      macroBtn.classList.add('active');
      macroStatus.classList.add('active');
      macroStatus.textContent = 'ON';
    } else {
      macroBtn.classList.remove('active');
      macroStatus.classList.remove('active');
      macroStatus.textContent = 'OFF';
    }
  });
  
  // Return to selection window
  backBtn.addEventListener('click', () => {
    // Close current window - selection window will reappear
    window.close();
  });
}); 