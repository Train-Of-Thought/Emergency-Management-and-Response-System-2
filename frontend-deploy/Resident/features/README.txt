EMRS - Resident Feature UI Improvements

Included files:
- resident-feature.html
- resident-feature.js
- resident-feature.css

Installation:
1. Back up your existing files in Resident/features/.
2. Replace the three files with these versions.
3. Keep the existing file names and paths.
4. Run the backend/frontend as usual and open Resident features from the dashboard.

This update is frontend-only and keeps the existing resident API routes and data contracts.

Main improvements:
- Emergency report history card hierarchy and clearer status badges.
- Notification unread/read states, unread count, and read action.
- Profile information layout using flex-wrap rather than CSS Grid.
- Preparedness checklist icons, flexible cards, completion states, progress bar, and API-backed persistence.
- Evacuation center compact map and directions to mapped centers.
- Community map filters, safer coordinate checks, observation-submission shortcut, and directions from current location.
- Assistance program dropdown fallback keys and clearer request status cards.
- Hazard Watch status labels and empty history state.
- Household form validation for age and partially filled emergency contacts, guarded row-removal handlers, and single-primary contact UI behavior.
- Shared visual states and keyboard focus styles.

Directions note:
Directions request browser geolocation permission and use the public OSRM routing service. GPS coordinates are sent to the routing provider to calculate the route; EMRS does not store the coordinates. Routing requires internet access and browser location support.

Verification performed:
- JavaScript syntax checked with Node.js (node --check).
- CSS brace counts checked for balance.
- Confirmed stylesheet contains no CSS Grid or media-query rules.
- Runtime/browser integration tests have not been performed in this packaged update.
