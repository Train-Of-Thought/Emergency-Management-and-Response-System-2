/* ============================== EMRS INCIDENT MAP ============================== */

(function () {
    const DEFAULT_CENTER = [10.2447, 123.7967];

    function safeText(value, fallback = 'Not provided') {
        return typeof value === 'string' && value.trim() ? value.trim() : fallback;
    }

    function coordinate(value) {
        if (value === null || value === undefined || value === '') return null;
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }

    function severityClass(severity) {
        const value = String(severity || '').toLowerCase();
        if (value.includes('critical') || value.includes('extreme')) return 'critical';
        if (value.includes('high') || value.includes('urgent')) return 'high';
        if (value.includes('low') || value.includes('minor')) return 'low';
        return 'normal';
    }

    function createPopup(item) {
        const wrapper = document.createElement('div');
        wrapper.className = 'emrs-map-popup';

        const title = document.createElement('strong');
        title.textContent = safeText(item.reference_number, 'Emergency report');
        wrapper.appendChild(title);

        [
            ['Incident', safeText(item.category_name)],
            ['Status', safeText(item.status || item.report_status || item.dispatch_status)],
            ['Severity', safeText(item.severity, 'Unassessed')],
            ['Barangay', safeText(item.barangay_name)],
            ['Address', safeText(item.address)],
            ['Description', safeText(item.description)]
        ].forEach(([label, value]) => {
            const line = document.createElement('p');
            const strong = document.createElement('b');
            strong.textContent = `${label}: `;
            line.append(strong, document.createTextNode(value));
            wrapper.appendChild(line);
        });

        return wrapper;
    }

    function create(options) {
        const container = document.getElementById(options.containerId);
        const statusElement = options.statusId ? document.getElementById(options.statusId) : null;
        if (!container || !window.L) return null;

        const map = L.map(container, { zoomControl: false }).setView(DEFAULT_CENTER, 13);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
        }).addTo(map);

        const markerLayer = L.layerGroup().addTo(map);
        const markersById = new Map();

        function setStatus(message) {
            if (statusElement) statusElement.textContent = message;
        }

        function update(records) {
            markerLayer.clearLayers();
            markersById.clear();
            const validRecords = (Array.isArray(records) ? records : []).filter(item => {
                const lat = coordinate(item.latitude); const lng = coordinate(item.longitude);
                const incidentPoint = lat !== null && lng !== null && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
                const responderPoint = (Array.isArray(item.responders) ? item.responders : []).some(person => {
                    const rLat = coordinate(person.latitude); const rLng = coordinate(person.longitude);
                    return rLat !== null && rLng !== null && rLat >= -90 && rLat <= 90 && rLng >= -180 && rLng <= 180;
                });
                return incidentPoint || responderPoint;
            });

            validRecords.forEach(item => {
                const lat = coordinate(item.latitude);
                const lng = coordinate(item.longitude);
                if (lat === null || lng === null || lat < -90 || lat > 90 || lng < -180 || lng > 180) return;
                const markerClass = severityClass(item.severity);
                const label = safeText(item.category_name, 'E').charAt(0).toUpperCase().replace(/[^A-Z0-9]/g, 'E');
                const icon = L.divIcon({
                    className: 'emrs-map-marker-wrapper',
                    html: `<span class="emrs-map-marker emrs-map-marker-${markerClass}">${label}</span>`,
                    iconSize: [32, 32],
                    iconAnchor: [16, 16]
                });
                const marker = L.marker([lat, lng], { icon, title: safeText(item.reference_number, 'Emergency report') });
                marker.bindPopup(createPopup(item), { maxWidth: 280 });
                marker.addTo(markerLayer);
                markersById.set(String(item.report_id), marker);
                if (typeof options.onMarkerClick === 'function') {
                    marker.on('click', () => options.onMarkerClick(item));
                }
            });

            const allPoints = validRecords.map(item => [coordinate(item.latitude), coordinate(item.longitude)])
                .filter(point => point[0] !== null && point[1] !== null);
            let responderMarkerCount = 0;
            validRecords.forEach(item => (Array.isArray(item.responders) ? item.responders : []).forEach(responder => {
                const lat = coordinate(responder.latitude); const lng = coordinate(responder.longitude);
                if (lat === null || lng === null || lat < -90 || lat > 90 || lng < -180 || lng > 180) return;
                const fresh = responder.location_updated_at && Date.now() - new Date(responder.location_updated_at).getTime() <= 60000;
                const active = !['Completed', 'Unable to Respond'].includes(responder.status);
                const marker = L.circleMarker([lat, lng], { radius: responder.is_lead ? 9 : 7, color: '#fff', weight: 2, fillColor: active && fresh ? (responder.is_lead ? '#b52d3b' : '#2877b8') : '#8996a3', fillOpacity: 1 });
                const popup = document.createElement('div'); const heading = document.createElement('strong');
                heading.textContent = `${safeText(responder.display_name, 'Responder')}${responder.is_lead ? ' · Lead Responder' : ''}`;
                const status = document.createElement('p'); status.textContent = `${safeText(responder.status)}${active && fresh ? ' · Current GPS' : ' · Last known GPS'}`;
                popup.append(heading, status); marker.bindPopup(popup).addTo(markerLayer); allPoints.push([lat, lng]); responderMarkerCount += 1;
            }));

            if (allPoints.length === 1) {
                map.setView(allPoints[0], 15);
            } else if (allPoints.length > 1) {
                const bounds = L.latLngBounds(allPoints);
                map.fitBounds(bounds.pad(0.18), { maxZoom: 15 });
            } else {
                map.setView(DEFAULT_CENTER, 13);
            }

            setStatus(validRecords.length
                ? `${validRecords.length} incident(s) and ${responderMarkerCount} Responder location(s). Grey markers indicate stale or last-known GPS.`
                : 'No incident reports with GPS coordinates are available yet.');
            window.setTimeout(() => map.invalidateSize(), 100);
            return validRecords.length;
        }

        function focus(reportId) {
            const marker = markersById.get(String(reportId));
            if (!marker) return false;
            map.setView(marker.getLatLng(), Math.max(map.getZoom(), 15));
            marker.openPopup();
            return true;
        }

        return {
            map,
            update,
            focus,
            zoomIn: () => map.zoomIn(),
            zoomOut: () => map.zoomOut(),
            refreshSize: () => map.invalidateSize()
        };
    }

    window.EMRSIncidentMap = { create };
})();
