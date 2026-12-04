EMRS PERSONNEL DASHBOARD UPDATE

Files included:
- personnel-dashboard.html
- personnel-dashboard.css
- personnel-dashboard.js

Replace these three files in your existing EMRS/Personnel folder.
No backend files or database changes are included.

Changes:
- Removed prototype navigation items that point to unsupported sections.
- Removed fake dashboard summary values and demo unit chips.
- Summaries now derive from the assigned-incidents API response.
- Added assignment status filtering.
- Improved incident card details, severity/status styling, and expandable details.
- Added optional operational notes when personnel advance an assignment.
- Kept the existing assignment API and allowed transition order: Assigned -> En Route -> On Scene -> Completed.
- Updated empty states and system connection messaging.

The update was syntax-checked with Node.js and the HTML parser. Browser testing against the live EMRS instance is still pending.
