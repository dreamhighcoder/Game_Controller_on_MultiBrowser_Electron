// Wait for document to load
document.addEventListener('DOMContentLoaded', async () => {
  // DOM element references
  const licenseKeyInput = document.getElementById('licenseKey');
  const validateBtn = document.getElementById('validateBtn');
  const retryBtn = document.getElementById('retryBtn');
  const useYesBtn = document.getElementById('useYesBtn');
  const useNoBtn = document.getElementById('useNoBtn');
  const useSavedBtn = document.getElementById('useSavedBtn');
  const enterNewBtn = document.getElementById('enterNewBtn');
  const licenseForm = document.getElementById('license-form');
  const licenseInputForm = document.getElementById('license-input-form');
  const savedLicenseNotification = document.getElementById('saved-license-notification');
  const savedLicenseDisplay = document.getElementById('saved-license-display');
  const checkingResult = document.getElementById('checking-result');
  const validResult = document.getElementById('valid-result');
  const invalidResult = document.getElementById('invalid-result');
  const invalidMessage = document.getElementById('invalid-message');
  const expirationInfo = document.getElementById('expiration-info');
  const licenseKeyDisplay = document.getElementById('license-key-display');
  
  // Load saved license information
  const savedLicense = await window.licenseAPI.getSavedLicense();
  if (savedLicense) {
    // Display saved license notification
    savedLicenseDisplay.textContent = maskLicenseKey(savedLicense);
    savedLicenseNotification.style.display = 'block';
    licenseInputForm.style.display = 'none';
    licenseKeyInput.value = savedLicense;
  }

  // Function to mask license key (show only last 4 characters)
  function maskLicenseKey(key) {
    if (!key || key.length <= 4) return key;
    return '•'.repeat(key.length - 4) + key.slice(-4);
  }

  // Function to hide all results
  function hideAllResults() {
    licenseForm.style.display = 'block';
    checkingResult.style.display = 'none';
    validResult.style.display = 'none';
    invalidResult.style.display = 'none';
  }
  
  // Function to show license input form
  function showLicenseInputForm() {
    savedLicenseNotification.style.display = 'none';
    licenseInputForm.style.display = 'block';
    licenseForm.style.display = 'block';
    validResult.style.display = 'none';
    invalidResult.style.display = 'none';
  }
  
  // Function to format a date
  function formatDate(dateString) {
    const date = new Date(dateString);
    const dateOptions = { year: 'numeric', month: 'long', day: 'numeric' };
    const timeOptions = { hour: '2-digit', minute: '2-digit' };
    
    return date.toLocaleDateString('en-US', dateOptions) + ' at ' + date.toLocaleTimeString('en-US', timeOptions);
  }
  
  // Function to display validation result
  function displayValidLicense(result) {
    licenseForm.style.display = 'none';
    checkingResult.style.display = 'none';
    validResult.style.display = 'block';
    invalidResult.style.display = 'none';
    
    // Display license information
    const expiration = new Date(result.expiration);
    const now = new Date();
    const daysUntilExpiration = Math.ceil((expiration - now) / (1000 * 60 * 60 * 24));
    
    // Build expiration information
    let expirationHtml = '';
    
    // Display activation date if available
    if (result.activationDate) {
      const activationDate = formatDate(result.activationDate);
      expirationHtml += `<p><strong>Activated on:</strong> ${activationDate}</p>`;
    }
    
    // Add expiration date
    const formattedExpiration = formatDate(result.expiration);
    expirationHtml += `<p><strong>Expires on:</strong> ${formattedExpiration}</p>`;
    
    expirationInfo.innerHTML = expirationHtml;
    
    // Add warning if expiration is near
    if (daysUntilExpiration <= 30) {
      expirationInfo.innerHTML += `
        <p style="color: var(--warning-color); font-weight: bold;">
          Warning: Your license expires in ${daysUntilExpiration} days
        </p>
      `;
      validResult.classList.add('warning');
    } else {
      validResult.classList.remove('warning');
    }
  }
  
  // Function to display invalid license
  function displayInvalidLicense(message) {
    licenseForm.style.display = 'none';
    checkingResult.style.display = 'none';
    validResult.style.display = 'none';
    invalidResult.style.display = 'block';
    
    invalidMessage.textContent = message || 'Unable to validate your license.';
  }
  
  // Function to validate license key
  async function validateLicenseKey(licenseKey) {
    if (!licenseKey) return;
    
    // Show loading indicator
    licenseForm.style.display = 'none';
    checkingResult.style.display = 'block';
    validResult.style.display = 'none';
    invalidResult.style.display = 'none';
    
    try {
      await window.licenseAPI.validateLicense(licenseKey);
      // The rest is handled by event listeners
    } catch (error) {
      console.error('Error during validation:', error);
      displayInvalidLicense('An unexpected error occurred.');
    }
  }
  
  // Event for "Use this license" button
  useSavedBtn.addEventListener('click', () => {
    // Check saved license status
    validateLicenseKey(savedLicense);
  });
  
  // Event for "Enter new license" button
  enterNewBtn.addEventListener('click', () => {
    showLicenseInputForm();
  });
  
  // Event for "Yes" button (use this license)
  useYesBtn.addEventListener('click', () => {
    console.log("Yes button clicked - Signal sent to main process");
    // Signal to main process that user validated the license
    window.licenseAPI.signalLicenseValidated();
  });
  
  // Event for "No" button (change license)
  useNoBtn.addEventListener('click', () => {
    // Show form to enter new license
    licenseKeyInput.value = '';
    showLicenseInputForm();
  });
  
  // Event during verification
  window.licenseAPI.onLicenseChecking(() => {
    licenseForm.style.display = 'none';
    checkingResult.style.display = 'block';
    validResult.style.display = 'none';
    invalidResult.style.display = 'none';
  });
  
  // Event after successful verification
  window.licenseAPI.onLicenseResult((result) => {
    if (result.valid) {
      const savedLicense = licenseKeyInput.value.trim();
      licenseKeyDisplay.textContent = maskLicenseKey(savedLicense);
      displayValidLicense(result);
    } else {
      displayInvalidLicense(result.message);
    }
  });
  
  // Event in case of verification error
  window.licenseAPI.onLicenseError((errorMessage) => {
    displayInvalidLicense(errorMessage);
  });
  
  // License validation event
  validateBtn.addEventListener('click', async () => {
    const licenseKey = licenseKeyInput.value.trim();
    
    if (!licenseKey) {
      invalidMessage.textContent = 'Please enter a license key.';
      invalidResult.style.display = 'block';
      return;
    }
    
    validateLicenseKey(licenseKey);
  });
  
  // Retry event
  retryBtn.addEventListener('click', () => {
    hideAllResults();
    // If a license was saved, show notification
    if (savedLicense) {
      savedLicenseDisplay.textContent = maskLicenseKey(savedLicense);
      savedLicenseNotification.style.display = 'block';
      licenseInputForm.style.display = 'none';
    } else {
      showLicenseInputForm();
    }
  });
  
  // Activate validation by Enter key
  licenseKeyInput.addEventListener('keypress', (event) => {
    if (event.key === 'Enter') {
      validateBtn.click();
    }
  });
}); 