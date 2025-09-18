document.addEventListener('DOMContentLoaded', () => {
  // Interface elements
  const gameMode = document.getElementById('game-mode');
  const viewCount = document.getElementById('view-count');
  const viewCountValue = document.getElementById('view-count-value');
  const startButton = document.getElementById('start-button');
  
  // Update the display of the number of views
  viewCount.addEventListener('input', () => {
    viewCountValue.textContent = viewCount.value;
  });
  
  // Launch the session when the button is clicked
  startButton.addEventListener('click', () => {
    // Simplified version - only the number of views and mode
    const config = {
      mode: gameMode.value,
      viewCount: parseInt(viewCount.value)
    };
    
    // Animate the button to show the click
    startButton.classList.add('clicked');
    
    // Send only basic config to main process
    window.electronAPI.startSession(config);
    
    // Reset button animation after a delay
    setTimeout(() => {
      startButton.classList.remove('clicked');
    }, 300);
  });
  
  // Additional animation for stars
  function createRandomStars() {
    const starsContainer = document.querySelector('.stars-container');
    
    if (!starsContainer) return;
    
    for (let i = 0; i < 20; i++) {
      const shootingStar = document.createElement('div');
      shootingStar.classList.add('shooting-star');
      
      // Randomly position shooting stars
      const startX = Math.random() * window.innerWidth;
      const startY = Math.random() * window.innerHeight;
      const angle = Math.random() * 45 + 15; // Angle between 15 and 60 degrees
      
      shootingStar.style.left = `${startX}px`;
      shootingStar.style.top = `${startY}px`;
      shootingStar.style.transform = `rotate(${angle}deg)`;
      
      // Random duration for animation
      const duration = Math.random() * 2 + 1;
      shootingStar.style.animationDuration = `${duration}s`;
      
      // Random delay for animation
      const delay = Math.random() * 10;
      shootingStar.style.animationDelay = `${delay}s`;
      
      starsContainer.appendChild(shootingStar);
    }
  }
  
  createRandomStars();
}); 