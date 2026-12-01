# Explorer UI (IR-6B)

Plain HTML, CSS and JavaScript. No build system, CDN or browser credentials.
Four views: overview, capability matrix with filters and evidence inspector,
resource explorer with inventory states, and compatibility search. All content
from the registry is rendered using textContent. Reload reads existing data,
not engines. Unknown, declared, discovered and qualified are distinct labels.
The evidence inspector shows the evidence kinds, snapshot IDs, conflicts,
qualification criterion and exclusion reasons supplied by the existing API;
it is not a full historical evidence browser. The demo launcher is in the
next slice. Browser and accessibility qualification remain separate.
