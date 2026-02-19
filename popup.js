let trackingNumbers = [];
let trackingResults = [];
let totalToTrack = 0;
let isTracking = false;

// Batch rendering
let pendingRenders = [];
let renderBatchTimer = null;

// Periodic check for background results
let backgroundCheckInterval = null;

document.addEventListener("DOMContentLoaded", () => {
  loadSavedData();
  startBackgroundCheck();
});

// Check for results even when popup reopens
function startBackgroundCheck() {
  if (backgroundCheckInterval) return;
  
  backgroundCheckInterval = setInterval(() => {
    if (isTracking) {
      chrome.storage.local.get(['trackingResults'], (res) => {
        if (res.trackingResults && res.trackingResults.length > trackingResults.length) {
          // New results added by background
          const newResults = res.trackingResults.slice(trackingResults.length);
          for (const result of newResults) {
            trackingResults.push(result);
            batchRender(result);
          }
          updateProgress();
        }
      });
    }
  }, 1000); // Check every second
}

window.addEventListener('beforeunload', () => {
  if (backgroundCheckInterval) {
    clearInterval(backgroundCheckInterval);
  }
});

// Start tracking
document.getElementById("startTracking").addEventListener("click", async () => {
  const textarea = document.getElementById("trackingNumbers");
  const raw = textarea.value.trim();

  if (!raw) {
    showStatus("Please enter tracking numbers", "error");
    return;
  }

  trackingNumbers = raw.split(/\r?\n/).map(n => n.trim()).filter(Boolean);
  trackingResults = [];
  totalToTrack = trackingNumbers.length;
  isTracking = true;

  disableUI(true);
  clearResults();
  
  // Clear old results from storage
  chrome.storage.local.set({ trackingResults: [] });
  
  document.getElementById("stats").style.display = "flex";
  updateStats(totalToTrack, 0, totalToTrack);
  showStatus(`🚀 Starting ${totalToTrack} shipments...`, "processing");

  // Send tracking numbers (controlled queue in background)
  for (const num of trackingNumbers) {
    chrome.runtime.sendMessage({ action: "trackShipment", trackingNumber: num });
  }
});

// Clear data
document.getElementById("clearData").addEventListener("click", () => {
  disableUI(false);
  clearResults();
  document.getElementById("trackingNumbers").value = "";
  chrome.storage.local.remove("trackingResults");
  trackingResults = [];
  trackingNumbers = [];
  totalToTrack = 0;
  showStatus("Data cleared", "success");
});

// Export to Excel
document.getElementById("exportExcel").addEventListener("click", () => {
  exportToExcel(trackingResults);
});

// Listen to messages from background
chrome.runtime.onMessage.addListener((req) => {
  if (req.action === "trackingResult") {
    trackingResults.push(req.data);
    batchRender(req.data);
    updateProgress();
  }

  if (req.action === "trackingError") {
    const err = {
      trackingNumber: req.trackingNumber,
      status: "❌ Error",
      deliveryDate: "N/A",
      deliveryTime: "N/A",
      currentLocation: req.error
    };
    trackingResults.push(err);
    batchRender(err);
    updateProgress();
  }
});

// Fast batch rendering
function batchRender(data) {
  pendingRenders.push(data);
  
  if (!renderBatchTimer) {
    renderBatchTimer = setTimeout(() => {
      const resultsDiv = document.getElementById("results");
      const fragment = document.createDocumentFragment();

      for (const d of pendingRenders) {
        const el = document.createElement("div");
        el.className = "result-item";
        
        // Add color coding for status
        let statusColor = '#667eea';
        if (d.status.includes('Error')) statusColor = '#f44336';
        else if (d.status.includes('Delivered')) statusColor = '#4caf50';
        
        el.style.borderLeftColor = statusColor;
        
        el.innerHTML = `
          <div><strong>Tracking #:</strong> ${d.trackingNumber}</div>
          <div><strong>Status:</strong> <span style="color: ${statusColor}; font-weight: 600;">${d.status}</span></div>
          <div><strong>Date:</strong> ${d.deliveryDate}</div>
          <div><strong>Time:</strong> ${d.deliveryTime}</div>
          <div><strong>Location:</strong> ${d.currentLocation}</div>
        `;
        fragment.appendChild(el);
      }

      resultsDiv.appendChild(fragment);
      resultsDiv.scrollTop = resultsDiv.scrollHeight;
      
      pendingRenders = [];
      renderBatchTimer = null;
    }, 150); // 150ms batch interval
  }
}

// Update progress
function updateProgress() {
  const done = trackingResults.length;
  const pending = totalToTrack - done;

  updateStats(totalToTrack, done, pending);

  if (done === totalToTrack && totalToTrack > 0) {
    isTracking = false;
    const errors = trackingResults.filter(r => r.status.includes('Error')).length;
    const success = done - errors;
    showStatus(`✅ Done! ${success} successful, ${errors} errors`, errors > 0 ? "error" : "success");
    disableUI(false);
    document.getElementById("exportExcel").style.display = "block";
    saveData();
  } else {
    showStatus(`📦 Processing... ${done}/${totalToTrack} completed`, "processing");
  }
}

// UI helpers
function showStatus(msg, type = "") {
  const s = document.getElementById("status");
  s.textContent = msg;
  s.className = "status " + type;
}

function disableUI(state) {
  document.getElementById("startTracking").disabled = state;
  document.getElementById("clearData").disabled = state;
}

function clearResults() {
  document.getElementById("results").innerHTML = "";
  document.getElementById("exportExcel").style.display = "none";
  document.getElementById("stats").style.display = "none";
  document.getElementById("status").textContent = "";
  pendingRenders = [];
  if (renderBatchTimer) {
    clearTimeout(renderBatchTimer);
    renderBatchTimer = null;
  }
}

function updateStats(total, done, pending) {
  document.getElementById("totalCount").textContent = total;
  document.getElementById("trackedCount").textContent = done;
  document.getElementById("pendingCount").textContent = pending;
}

// Storage
function saveData() {
  chrome.storage.local.set({ trackingResults });
}

function loadSavedData() {
  chrome.storage.local.get(["trackingResults"], (res) => {
    if (res.trackingResults?.length) {
      trackingResults = res.trackingResults;
      totalToTrack = trackingResults.length;
      
      for (const d of trackingResults) {
        batchRender(d);
      }
      
      document.getElementById("exportExcel").style.display = "block";
      document.getElementById("stats").style.display = "flex";
      updateStats(totalToTrack, totalToTrack, 0);
      
      const errors = trackingResults.filter(r => r.status.includes('Error')).length;
      showStatus(`Loaded ${totalToTrack} results (${errors} errors)`, "success");
    }
  });
}

// CSV export
function exportToExcel(data) {
  if (!data.length) {
    showStatus("No data to export", "error");
    return;
  }

  const headers = ["Tracking Number", "Status", "Delivery Date", "Delivery Time", "Location"];
  const csvRows = [headers.join(",")];
  
  for (const d of data) {
    const status = d.status.replace(/[❌✅]/g, '').trim();
    csvRows.push(
      [d.trackingNumber, status, d.deliveryDate, d.deliveryTime, d.currentLocation]
        .map(x => `"${x}"`)
        .join(",")
    );
  }

  const blob = new Blob([csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ekart_tracking_${new Date().toISOString().split("T")[0]}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  
  showStatus("✅ Exported successfully!", "success");
}