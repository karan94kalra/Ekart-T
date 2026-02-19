// ⚡ OPTIMIZED BACKGROUND - Stable + Fast
const MAX_CONCURRENT = 2; // Only 2 tabs at a time (stable)
let activeTracking = 0;
let trackingQueue = [];
let ekartTab = null; // Reuse same tab

// Keep service worker alive
let keepAliveInterval;
function startKeepAlive() {
  if (!keepAliveInterval) {
    keepAliveInterval = setInterval(() => {
      chrome.runtime.getPlatformInfo(() => {
        // Just to keep service worker active
      });
    }, 20000); // Every 20 seconds
  }
}

function stopKeepAlive() {
  if (keepAliveInterval) {
    clearInterval(keepAliveInterval);
    keepAliveInterval = null;
  }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'trackShipment') {
    startKeepAlive(); // Keep service worker alive during tracking
    trackingQueue.push(request.trackingNumber);
    processQueue();
    sendResponse({ queued: true });
  }
  return true; // Keep channel open
});

// Process queue with controlled concurrency
async function processQueue() {
  while (trackingQueue.length > 0 && activeTracking < MAX_CONCURRENT) {
    const trackingNumber = trackingQueue.shift();
    activeTracking++;
    trackShipmentOptimized(trackingNumber).finally(() => {
      activeTracking--;
      if (trackingQueue.length > 0) {
        processQueue();
      } else if (activeTracking === 0) {
        stopKeepAlive(); // Stop keep-alive when all done
      }
    });
  }
}

// Optimized tracking - reuses tab
async function trackShipmentOptimized(trackingNumber) {
  try {
    // Find or create tab
    if (!ekartTab || !(await isTabValid(ekartTab.id))) {
      ekartTab = await chrome.tabs.create({
        url: 'https://www.ekartlogistics.com/ekartlogistics-web',
        active: false
      });
      await waitForPageLoad(ekartTab.id, 10000);
      await sleep(1500);
    } else {
      // Reload existing tab
      await chrome.tabs.reload(ekartTab.id);
      await waitForPageLoad(ekartTab.id, 8000);
      await sleep(1000);
    }

    // Inject tracking number
    await chrome.scripting.executeScript({
      target: { tabId: ekartTab.id },
      func: enterTrackingNumberOptimized,
      args: [trackingNumber]
    });

    // Wait for results
    await sleep(3000);

    // Extract data
    const results = await chrome.scripting.executeScript({
      target: { tabId: ekartTab.id },
      func: extractLatestTrackingDetails,
      args: [trackingNumber]
    });

    if (results && results[0] && results[0].result) {
      const data = results[0].result;
      // Validate data
      if (data.status === 'N/A' && data.deliveryDate === 'N/A' && data.currentLocation === 'N/A') {
        throw new Error('No tracking data found on page');
      }
      
      // Send result back to popup
      try {
        await chrome.runtime.sendMessage({
          action: 'trackingResult',
          data: data
        });
      } catch (e) {
        // If popup is closed, save to storage
        chrome.storage.local.get(['trackingResults'], (res) => {
          const results = res.trackingResults || [];
          results.push(data);
          chrome.storage.local.set({ trackingResults: results });
        });
      }
    } else {
      throw new Error('Could not extract tracking details');
    }

  } catch (error) {
    console.error('Tracking error:', error);
    // Send error back to popup
    try {
      await chrome.runtime.sendMessage({
        action: 'trackingError',
        trackingNumber: trackingNumber,
        error: error.message
      });
    } catch (e) {
      // If popup closed, save error to storage
      chrome.storage.local.get(['trackingResults'], (res) => {
        const results = res.trackingResults || [];
        results.push({
          trackingNumber: trackingNumber,
          status: "❌ Error",
          deliveryDate: "N/A",
          deliveryTime: "N/A",
          currentLocation: error.message
        });
        chrome.storage.local.set({ trackingResults: results });
      });
    }
  }
}

// Check if tab is still valid
async function isTabValid(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    return tab && !tab.discarded;
  } catch {
    return false;
  }
}

function waitForPageLoad(tabId, timeout = 10000) {
  return new Promise((resolve) => {
    const listener = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
    setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }, timeout);
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Optimized input injection with better selectors
function enterTrackingNumberOptimized(trackingNumber) {
  return new Promise((resolve) => {
    // Wait a bit for page to be fully ready
    setTimeout(() => {
      const inputSelectors = [
        '#trackingNumber', 
        '#tracking-number', 
        '#awb-number', 
        '#awbNumber',
        'input[name="trackingNumber"]', 
        'input[name="awbNumber"]',
        'input[placeholder*="tracking" i]', 
        'input[placeholder*="AWB" i]',
        'input[placeholder*="number" i]',
        'input[type="text"]', 
        '.tracking-input', 
        '#tracking_no',
        'input.form-control'
      ];

      let input = null;
      for (const selector of inputSelectors) {
        const elements = document.querySelectorAll(selector);
        for (const el of elements) {
          if (el.offsetParent !== null && !el.disabled) {
            input = el;
            break;
          }
        }
        if (input) break;
      }

      if (input) {
        // Clear previous value
        input.value = '';
        input.focus();
        
        // Set new value with events
        input.value = trackingNumber;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));

        setTimeout(() => {
          const buttonSelectors = [
            '#track-btn', 
            '#trackBtn', 
            'button[type="submit"]', 
            '.track-button',
            '.btn-track', 
            'button.track', 
            'input[type="submit"]',
            'button.btn-primary',
            'button.btn'
          ];

          let button = null;
          for (const selector of buttonSelectors) {
            const elements = document.querySelectorAll(selector);
            for (const el of elements) {
              if (el.offsetParent !== null && !el.disabled) {
                button = el;
                break;
              }
            }
            if (button) break;
          }

          if (!button) {
            const buttons = document.querySelectorAll('button, input[type="submit"], a.btn');
            for (const btn of buttons) {
              const text = btn.textContent.toLowerCase();
              if (text.includes('track') || text.includes('search') || text.includes('submit') || text.includes('go')) {
                button = btn;
                break;
              }
            }
          }

          if (button) {
            button.click();
          } else {
            const form = input.closest('form');
            if (form) {
              form.submit();
            } else {
              // Try pressing Enter
              input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
            }
          }
          resolve();
        }, 500);
      } else {
        console.error('Tracking input not found on page');
        resolve();
      }
    }, 300);
  });
}

// Enhanced extraction function
function extractLatestTrackingDetails(trackingNumber) {
  const data = {
    trackingNumber,
    status: 'N/A',
    deliveryDate: 'N/A',
    deliveryTime: 'N/A',
    currentLocation: 'N/A'
  };

  try {
    // Wait for results to load
    const maxWait = 50; // 5 seconds max
    let waitCount = 0;
    
    const checkInterval = setInterval(() => {
      waitCount++;
      if (waitCount > maxWait) {
        clearInterval(checkInterval);
      }
    }, 100);

    // Find tracking table
    const table = document.querySelector('table, .tracking-table, .shipment-details table, [class*="tracking"] table, [class*="shipment"] table');
    
    if (table) {
      const rows = Array.from(table.querySelectorAll('tr')).filter(r => {
        const cells = r.querySelectorAll('td');
        return cells.length >= 2;
      });

      if (rows.length > 0) {
        // Get last row (latest update)
        const lastRow = rows[rows.length - 1];
        const cells = Array.from(lastRow.querySelectorAll('td')).map(td => td.textContent.trim());

        if (cells.length >= 4) {
          data.deliveryDate = cells[0] || 'N/A';
          data.deliveryTime = cells[1] || 'N/A';
          data.currentLocation = cells[2] || 'N/A';
          data.status = cells[3] || 'N/A';
        } else if (cells.length === 3) {
          data.deliveryDate = cells[0] || 'N/A';
          data.deliveryTime = cells[1] || 'N/A';
          data.currentLocation = cells[2] || 'N/A';
          data.status = 'In Transit';
        } else if (cells.length === 2) {
          data.currentLocation = cells[0] || 'N/A';
          data.status = cells[1] || 'N/A';
        }
      }
    }

    // Fallback: search for specific elements
    if (data.status === 'N/A') {
      const statusEl = document.querySelector('.shipment-status, .status, .order-status, [class*="status"]');
      if (statusEl) data.status = statusEl.textContent.trim();
    }

    if (data.deliveryDate === 'N/A') {
      const dateEl = document.querySelector('.delivered-on, .delivery-date, .expected-delivery, [class*="date"]');
      if (dateEl) data.deliveryDate = dateEl.textContent.trim();
    }

    if (data.currentLocation === 'N/A') {
      const locationEl = document.querySelector('.place, .location, .hub, [class*="location"], [class*="place"]');
      if (locationEl) data.currentLocation = locationEl.textContent.trim();
    }

    // Clean up data
    for (let key in data) {
      if (typeof data[key] === 'string') {
        data[key] = data[key].replace(/\s+/g, ' ').replace(/[\r\n\t]/g, ' ').trim();
      }
    }

    // Extract from page text as last resort
    if (data.deliveryDate === 'N/A' || data.deliveryTime === 'N/A' || data.currentLocation === 'N/A') {
      const text = document.body.innerText;
      
      const dateMatch = text.match(/(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})|([A-Z][a-z]+,\s+[A-Z][a-z]+\s+\d{1,2},\s+\d{4})/);
      const timeMatch = text.match(/(\d{1,2}:\d{2}\s*(?:AM|PM))/i);
      const placeMatch = text.match(/\b([A-Z]{2,}(?:\s+[A-Z]{2,})?)\b/g);

      if (dateMatch && data.deliveryDate === 'N/A') {
        data.deliveryDate = dateMatch[0];
      }
      if (timeMatch && data.deliveryTime === 'N/A') {
        data.deliveryTime = timeMatch[0];
      }
      if (placeMatch && data.currentLocation === 'N/A') {
        // Get last place name (usually current location)
        data.currentLocation = placeMatch[placeMatch.length - 1];
      }
    }

  } catch (err) {
    console.error('Error extracting tracking details:', err);
  }

  return data;
}