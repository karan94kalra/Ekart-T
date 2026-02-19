// Content script runs on Ekart Logistics website
// This script helps monitor page changes and extract data

console.log('Ekart Tracking Assistant - Content Script Loaded');

// Monitor for dynamic content loading
const observer = new MutationObserver((mutations) => {
  // Check if tracking results have loaded
  const trackingResults = document.querySelector('.tracking-results, .shipment-details, [class*="result"], [class*="tracking"]');
  
  if (trackingResults) {
    console.log('Tracking results detected on page');
  }
});

// Start observing the document
if (document.body) {
  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
}

// Helper function to wait for element
function waitForElement(selector, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const element = document.querySelector(selector);
    if (element) {
      resolve(element);
      return;
    }
    
    const observer = new MutationObserver(() => {
      const element = document.querySelector(selector);
      if (element) {
        observer.disconnect();
        resolve(element);
      }
    });
    
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
    
    setTimeout(() => {
      observer.disconnect();
      reject(new Error('Element not found within timeout'));
    }, timeout);
  });
}

// Listen for messages from background script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'extractData') {
    const data = extractTrackingData();
    sendResponse({ data: data });
  }
  
  if (request.action === 'checkPageLoaded') {
    sendResponse({ loaded: document.readyState === 'complete' });
  }
  
  return true; // Keep message channel open for async response
});

// Extract tracking data from the page
function extractTrackingData() {
  const data = {
    status: extractField(['status', 'order status', 'shipment status', 'delivery status']),
    deliveryDate: extractField(['delivery date', 'expected delivery', 'delivery', 'date']),
    deliveryTime: extractField(['delivery time', 'time', 'delivered at']),
    currentLocation: extractField(['current location', 'location', 'hub', 'facility', 'origin'])
  };
  
  return data;
}

// Helper to extract field by various possible labels
function extractField(possibleLabels) {
  // Try to find in table structure
  const rows = document.querySelectorAll('tr, .row, .field, .info-item, .detail-item');
  
  for (const row of rows) {
    const rowText = row.textContent.toLowerCase();
    
    for (const label of possibleLabels) {
      if (rowText.includes(label.toLowerCase())) {
        // Try to extract value from different structures
        
        // Table cells
        const cells = row.querySelectorAll('td');
        if (cells.length >= 2) {
          return cells[cells.length - 1].textContent.trim();
        }
        
        // Span/div structure
        const valueElement = row.querySelector('.value, span:last-child, div:last-child');
        if (valueElement) {
          return valueElement.textContent.trim();
        }
        
        // Colon-separated text
        const text