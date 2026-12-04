/* ============================== EMRS ROAD ROUTING SERVICE ============================== */

(function () {
    'use strict';

    const ROUTING_BASE_URL = 'https://router.project-osrm.org/route/v1/driving';

    async function getDrivingRoute(start, destination) {
        const valid = point => point && Number.isFinite(Number(point.latitude)) &&
            Number.isFinite(Number(point.longitude)) &&
            Number(point.latitude) >= -90 && Number(point.latitude) <= 90 &&
            Number(point.longitude) >= -180 && Number(point.longitude) <= 180;

        if (!valid(start) || !valid(destination)) {
            throw new Error('Valid reporter and response-unit coordinates are required for road routing.');
        }

        const coordinates = `${Number(start.longitude)},${Number(start.latitude)};${Number(destination.longitude)},${Number(destination.latitude)}`;
        const url = `${ROUTING_BASE_URL}/${coordinates}?overview=full&geometries=geojson&steps=false`;
        const response = await fetch(url, { headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error('The road-routing service is temporarily unavailable.');

        const data = await response.json();
        const route = data.routes && data.routes[0];
        if (data.code !== 'Ok' || !route || !route.geometry || !Array.isArray(route.geometry.coordinates)) {
            throw new Error('A road route could not be found between the current locations.');
        }

        return {
            coordinates: route.geometry.coordinates.map(point => [Number(point[1]), Number(point[0])]),
            distanceMeters: Number(route.distance),
            durationSeconds: Number(route.duration)
        };
    }

    window.EMRSRouteService = Object.freeze({ getDrivingRoute });
})();
