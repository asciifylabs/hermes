/* UniFi Sentinel Dashboard - Vanilla JavaScript */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Configuration
  // ---------------------------------------------------------------------------
  var API_BASE = '';
  var DEFAULT_HOURS = 24;
  var REFRESH_INTERVAL = 30000;

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  var charts = {};
  var currentTimeRange = DEFAULT_HOURS;
  var pollTimer = null;

  // ---------------------------------------------------------------------------
  // API Helpers
  // ---------------------------------------------------------------------------

  /**
   * Fetch JSON from the given path. Returns parsed object or null on error.
   */
  async function fetchJSON(path) {
    try {
      var response = await fetch(API_BASE + path);
      if (!response.ok) {
        console.error('API error:', response.status, path);
        return null;
      }
      return await response.json();
    } catch (err) {
      console.error('Fetch failed:', path, err);
      return null;
    }
  }

  /**
   * Convert ISO 8601 timestamp to relative time string.
   */
  function relativeTime(isoString) {
    if (!isoString) return 'Unknown';
    var now = Date.now();
    var then = new Date(isoString).getTime();
    var diffMs = now - then;
    if (isNaN(diffMs) || diffMs < 0) return 'Just now';

    var seconds = Math.floor(diffMs / 1000);
    if (seconds < 60) return seconds + 's ago';
    var minutes = Math.floor(seconds / 60);
    if (minutes < 60) return minutes + ' min ago';
    var hours = Math.floor(minutes / 60);
    if (hours < 24) return hours + ' hour' + (hours !== 1 ? 's' : '') + ' ago';
    var days = Math.floor(hours / 24);
    return days + ' day' + (days !== 1 ? 's' : '') + ' ago';
  }

  /**
   * Compute ISO start timestamp for telemetry queries.
   */
  function computeStart(hours) {
    var h = hours || currentTimeRange;
    var d = new Date(Date.now() - h * 3600 * 1000);
    return d.toISOString();
  }

  /**
   * Truncate a string to a maximum length, appending ellipsis if truncated.
   */
  function truncate(str, maxLen) {
    if (!str) return '';
    if (str.length <= maxLen) return str;
    return str.substring(0, maxLen) + '...';
  }

  /**
   * Escape HTML special characters.
   */
  function escapeHtml(str) {
    if (!str) return '';
    var div = document.createElement('div');
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
  }

  // ---------------------------------------------------------------------------
  // Render Functions
  // ---------------------------------------------------------------------------

  /**
   * Render device grid from status API response.
   */
  function renderDevices(data) {
    var container = document.getElementById('device-grid');
    if (!data || !data.devices || data.devices.length === 0) {
      container.innerHTML = '<p class="empty-state">No devices found</p>';
      document.getElementById('device-count').textContent = '0';
      return;
    }

    document.getElementById('device-count').textContent = data.device_count || data.devices.length;

    // Group by type
    var groups = {};
    data.devices.forEach(function (device) {
      var type = device.type || 'unknown';
      if (!groups[type]) groups[type] = [];
      groups[type].push(device);
    });

    var html = '';
    var typeOrder = ['ugw', 'usw', 'uap', 'client', 'unknown'];
    var typeLabels = {
      ugw: 'Gateways', usw: 'Switches', uap: 'Access Points',
      client: 'Clients', unknown: 'Other'
    };

    // Sort groups by defined order, then alphabetically
    var sortedTypes = Object.keys(groups).sort(function (a, b) {
      var ia = typeOrder.indexOf(a);
      var ib = typeOrder.indexOf(b);
      if (ia === -1) ia = 999;
      if (ib === -1) ib = 999;
      return ia - ib;
    });

    sortedTypes.forEach(function (type) {
      var devices = groups[type];
      var label = typeLabels[type] || type.toUpperCase();
      html += '<div class="device-group-header">' + escapeHtml(label) +
        ' (' + devices.length + ')</div>';

      devices.forEach(function (d) {
        var name = d.name || d.mac;
        var badgeClass = type.toLowerCase();
        html += '<div class="device-card">' +
          '<div class="device-card-name">' +
          '<span class="device-type-badge ' + escapeHtml(badgeClass) + '">' +
          escapeHtml(type.toUpperCase()) + '</span> ' +
          escapeHtml(name) +
          '</div>' +
          '<div class="device-card-detail">' +
          (d.model ? '<span>Model: ' + escapeHtml(d.model) + '</span>' : '') +
          (d.firmware ? '<span>Firmware: ' + escapeHtml(d.firmware) + '</span>' : '') +
          '<span>Last seen: ' + relativeTime(d.last_seen) + '</span>' +
          '</div></div>';
      });
    });

    container.innerHTML = html;
  }

  /**
   * Render recommendations panel from recommendations API response.
   */
  function renderRecommendations(data) {
    var container = document.getElementById('recommendations-panel');
    if (!data || !data.recommendations || data.recommendations.length === 0) {
      container.innerHTML = '<p class="empty-state">No active recommendations</p>';
      return;
    }

    var html = '';
    data.recommendations.forEach(function (rec) {
      var severity = (rec.severity || 'info').toLowerCase();
      var detail = truncate(rec.detail || '', 200);
      var devices = Array.isArray(rec.affected_devices) ? rec.affected_devices.join(', ') : '';

      html += '<div class="recommendation-item ' + escapeHtml(severity) + '">' +
        '<div class="recommendation-header">' +
        '<span class="severity-badge ' + escapeHtml(severity) + '">' +
        escapeHtml(severity) + '</span>' +
        '<span class="recommendation-title">' + escapeHtml(rec.title) + '</span>' +
        '</div>' +
        (detail ? '<p class="recommendation-detail">' + escapeHtml(detail) + '</p>' : '') +
        (devices ? '<p class="recommendation-devices">Devices: ' + escapeHtml(devices) + '</p>' : '') +
        '<p class="recommendation-time">' + relativeTime(rec.created_at) + '</p>' +
        '</div>';
    });

    container.innerHTML = html;
  }

  /**
   * Render Chart.js line charts from telemetry API response.
   */
  function renderCharts(data) {
    renderSingleChart(
      'client-count-chart',
      'client-count-empty',
      'clientCount',
      data,
      'client_count',
      'Client Count',
      'rgba(59, 130, 246, 1)',
      'rgba(59, 130, 246, 0.1)'
    );

    renderSingleChart(
      'channel-util-chart',
      'channel-util-empty',
      'channelUtil',
      data,
      'channel_utilization',
      'Channel Utilization (%)',
      'rgba(245, 158, 11, 1)',
      'rgba(245, 158, 11, 0.1)'
    );
  }

  /**
   * Render a single Chart.js chart for a specific metric.
   */
  function renderSingleChart(canvasId, emptyId, chartKey, data, metricName, label, borderColor, bgColor) {
    var canvas = document.getElementById(canvasId);
    var emptyEl = document.getElementById(emptyId);

    // Destroy existing chart instance
    if (charts[chartKey]) {
      charts[chartKey].destroy();
      charts[chartKey] = null;
    }

    if (!data || !data.data) {
      canvas.style.display = 'none';
      emptyEl.hidden = false;
      return;
    }

    // Filter data points for this metric
    var points = data.data.filter(function (dp) {
      return dp.metric === metricName;
    });

    if (points.length === 0) {
      canvas.style.display = 'none';
      emptyEl.hidden = false;
      return;
    }

    canvas.style.display = 'block';
    emptyEl.hidden = true;

    // Sort by timestamp
    points.sort(function (a, b) {
      var ta = a.hour || a.timestamp || '';
      var tb = b.hour || b.timestamp || '';
      return ta.localeCompare(tb);
    });

    var labels = points.map(function (p) {
      var ts = p.hour || p.timestamp || '';
      try {
        var d = new Date(ts);
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      } catch (_) {
        return ts;
      }
    });

    var values = points.map(function (p) {
      return p.avg_value != null ? p.avg_value : (p.value != null ? p.value : 0);
    });

    charts[chartKey] = new Chart(canvas.getContext('2d'), {
      type: 'line',
      data: {
        labels: labels,
        datasets: [{
          label: label,
          data: values,
          borderColor: borderColor,
          backgroundColor: bgColor,
          borderWidth: 2,
          fill: true,
          tension: 0.3,
          pointRadius: 2,
          pointHoverRadius: 5
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { maxRotation: 45, font: { size: 11 } }
          },
          y: {
            beginAtZero: true,
            ticks: { font: { size: 11 } }
          }
        }
      }
    });
  }

  /**
   * Update SSE connection status indicator.
   */
  function updateConnectionStatus(connected) {
    var indicator = document.getElementById('status-indicator');
    var statusText = document.getElementById('status-text');
    var sseStatus = document.getElementById('sse-status');

    if (connected) {
      indicator.className = 'status-indicator connected';
      statusText.textContent = 'Connected';
      if (sseStatus) sseStatus.textContent = 'Connected';
    } else {
      indicator.className = 'status-indicator disconnected';
      statusText.textContent = 'Disconnected';
      if (sseStatus) sseStatus.textContent = 'Disconnected';
    }
  }

  // ---------------------------------------------------------------------------
  // Data Loading
  // ---------------------------------------------------------------------------

  /**
   * Load all data from API endpoints in parallel.
   */
  async function loadAll() {
    var startParam = computeStart();
    var results = await Promise.all([
      fetchJSON('/api/status'),
      fetchJSON('/api/recommendations'),
      fetchJSON('/api/telemetry?resolution=hourly&start=' + encodeURIComponent(startParam))
    ]);

    renderDevices(results[0]);
    renderRecommendations(results[1]);
    renderCharts(results[2]);

    // Update last-updated timestamp
    var el = document.getElementById('last-updated');
    if (el) {
      el.textContent = new Date().toLocaleTimeString();
    }
  }

  // ---------------------------------------------------------------------------
  // SSE Connection
  // ---------------------------------------------------------------------------

  /**
   * Establish Server-Sent Events connection for live updates.
   */
  function connectSSE() {
    var source;
    try {
      source = new EventSource(API_BASE + '/api/events');
    } catch (_) {
      console.warn('EventSource not available');
      return;
    }

    source.addEventListener('open', function () {
      updateConnectionStatus(true);
    });

    source.addEventListener('error', function () {
      updateConnectionStatus(false);
      // EventSource auto-reconnects by default
    });

    source.addEventListener('status', function (e) {
      try {
        var data = JSON.parse(e.data);
        renderDevices(data);
      } catch (err) {
        console.error('Failed to parse status event:', err);
      }
    });

    source.addEventListener('recommendation', function () {
      // Re-fetch full list for simplicity
      fetchJSON('/api/recommendations').then(function (data) {
        if (data) renderRecommendations(data);
      });
    });

    source.addEventListener('telemetry', function () {
      // Re-fetch telemetry for chart update
      var startParam = computeStart();
      fetchJSON('/api/telemetry?resolution=hourly&start=' + encodeURIComponent(startParam))
        .then(function (data) {
          if (data) renderCharts(data);
        });
    });
  }

  // ---------------------------------------------------------------------------
  // Time Range Selector
  // ---------------------------------------------------------------------------

  function initTimeRangeSelector() {
    var buttons = document.querySelectorAll('.time-range-btn');
    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        // Update active state
        buttons.forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');

        // Update time range and re-fetch
        currentTimeRange = parseInt(btn.getAttribute('data-hours'), 10) || DEFAULT_HOURS;
        var startParam = computeStart();
        fetchJSON('/api/telemetry?resolution=hourly&start=' + encodeURIComponent(startParam))
          .then(function (data) {
            if (data) renderCharts(data);
          });
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Initialization
  // ---------------------------------------------------------------------------

  document.addEventListener('DOMContentLoaded', function () {
    loadAll();
    connectSSE();
    initTimeRangeSelector();

    // Fallback polling in case SSE disconnects
    pollTimer = setInterval(loadAll, REFRESH_INTERVAL);
  });

})();
