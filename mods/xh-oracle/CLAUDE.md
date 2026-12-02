# xh-oracle

A low-key oracle in the sidebar, between the sun bar and the photo. Inspired by the Co-Star look.

- Fixed at 98px (min = max in the layout block), sized to fit its text with little margin.
- Mono caps header with the moon's sign and phase, computed locally. Then one reading in Cochin (macOS serif), two lines at most.
- The reading changes at 6am and 6pm. It comes from the pool for the moon sign's element: 32 readings per element, 128 in all.
- Click to turn it over to a Do / Don't list.
- All text is in `lines.js`.
- Monochrome on purpose: no accent color.
