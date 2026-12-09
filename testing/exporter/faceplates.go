package main

import "strconv"

// Reusable, vendor-neutral SVG faceplate components for rack drawings —
// modeled on common rear-panel layouts (RJ45 groups with yellow tabs, SFP
// cages, hot-swap PSU modules with fans, vent grilles, VGA/serial connectors,
// C13 PDU outlets). Compose these to draw device faceplates; weathermap
// status nodes are placed inside fpPortFrame frames so the live status square
// appears seated in a metal port opening.
//
// All coordinates are centers unless noted. Colors follow the dark demo theme.

func i2s(n int) string { return strconv.Itoa(n) }

// fpPortFrame draws a recessed metal opening sized to sit behind a small
// weathermap status node (~24x18): the node renders inside the frame.
func fpPortFrame(cx, cy int) string {
	return `<rect x="` + i2s(cx-15) + `" y="` + i2s(cy-12) + `" width="30" height="24" rx="3" fill="#0e1014" stroke="#4a5162" stroke-width="1.5"/>`
}

// fpGroupTab draws the port-group marker strip common on switch faceplates,
// spanning x1..x2 at height y. Drawn in a neutral tone: on a weathermap,
// yellow is a load color, so a yellow strip reads as a cable.
func fpGroupTab(x1, x2, y int) string {
	return `<rect x="` + i2s(x1) + `" y="` + i2s(y) + `" width="` + i2s(x2-x1) + `" height="2" rx="1" fill="#4a5162"/>`
}

// fpRJ45 draws a small realistic RJ45 jack (pin strip + clip notch) for
// decorative rows like patch panels where no status node overlays it.
func fpRJ45(cx, cy int) string {
	x, y := cx-8, cy-8
	return `<g><rect x="` + i2s(x) + `" y="` + i2s(y) + `" width="16" height="16" rx="2" fill="#0e1014" stroke="#39445a" stroke-width="1"/>` +
		`<rect x="` + i2s(x+3) + `" y="` + i2s(y+2) + `" width="10" height="3" fill="#2e3a4d"/>` +
		`<rect x="` + i2s(x+5) + `" y="` + i2s(y+12) + `" width="6" height="3" fill="#1b2330"/></g>`
}

// fpSFP draws an SFP/SFP+ cage with its pull tab.
func fpSFP(cx, cy int) string {
	x, y := cx-17, cy-7
	return `<g><rect x="` + i2s(x) + `" y="` + i2s(y) + `" width="34" height="14" rx="2" fill="#0e1014" stroke="#4a5162" stroke-width="1.2"/>` +
		`<rect x="` + i2s(x+3) + `" y="` + i2s(y+4) + `" width="20" height="6" fill="#1b2330"/>` +
		`<rect x="` + i2s(x+26) + `" y="` + i2s(y+3) + `" width="5" height="8" rx="1" fill="#3d4556"/></g>`
}

// fpFan draws a fan opening with blades, as on PSU modules and chassis vents.
func fpFan(cx, cy, r int) string {
	s := `<g><circle cx="` + i2s(cx) + `" cy="` + i2s(cy) + `" r="` + i2s(r) + `" fill="#0e1014" stroke="#39445a" stroke-width="1.2"/>`
	// four blades as arcs approximated with rotated ellipses
	for a := 0; a < 4; a++ {
		s += `<ellipse cx="` + i2s(cx) + `" cy="` + i2s(cy) + `" rx="` + i2s(r-3) + `" ry="3" fill="#232a38" transform="rotate(` + i2s(a*45) + ` ` + i2s(cx) + ` ` + i2s(cy) + `)"/>`
	}
	return s + `<circle cx="` + i2s(cx) + `" cy="` + i2s(cy) + `" r="3" fill="#3d4556"/></g>`
}

// fpVent draws a dot-grid ventilation grille w x h at top-left x,y.
func fpVent(x, y, w, h int) string {
	s := `<g fill="#0e1014">`
	for yy := y; yy < y+h; yy += 6 {
		off := 0
		if ((yy-y)/6)%2 == 1 {
			off = 3
		}
		for xx := x + off; xx < x+w; xx += 6 {
			s += `<circle cx="` + i2s(xx) + `" cy="` + i2s(yy) + `" r="1.6"/>`
		}
	}
	return s + `</g>`
}

// fpC13 draws a C13 PDU outlet: the socket's outline with its two chamfered
// top corners. A status node sits inside it to show whether the outlet is
// energized.
func fpC13(cx, cy int) string {
	return `<path d="M` + i2s(cx-14) + `,` + i2s(cy+12) + ` V` + i2s(cy-5) + ` L` + i2s(cx-7) + `,` + i2s(cy-12) +
		` H` + i2s(cx+7) + ` L` + i2s(cx+14) + `,` + i2s(cy-5) + ` V` + i2s(cy+12) + ` Z" fill="#0e1014" stroke="#5a6478" stroke-width="1.5"/>`
}

// fpCableManager draws a 1U horizontal cable manager h px tall: a brush slot
// with D-rings, top-left x,y, w wide. Cables are routed through it.
func fpCableManager(x, y, w, h int) string {
	s := `<g><rect x="` + i2s(x) + `" y="` + i2s(y+1) + `" width="` + i2s(w) + `" height="` + i2s(h-2) + `" rx="3" fill="#15181e" stroke="#2a303b" stroke-width="1.5"/>` +
		`<rect x="` + i2s(x+8) + `" y="` + i2s(y+h/2-2) + `" width="` + i2s(w-16) + `" height="5" rx="2.5" fill="#0b0d11"/>`
	for i := 0; i < 5; i++ {
		rx := x + 40 + i*(w-80)/4 - 11
		s += `<rect x="` + i2s(rx) + `" y="` + i2s(y+4) + `" width="22" height="` + i2s(h-8) + `" rx="7" fill="none" stroke="#2f3644" stroke-width="2"/>`
	}
	return s + `</g>`
}

// fpDriveBay draws a hot-swap drive carrier, top-left x,y: handle, latch and
// activity light (unlit: the map shows real status, not decoration).
func fpDriveBay(x, y int) string {
	return `<g><rect x="` + i2s(x) + `" y="` + i2s(y) + `" width="46" height="24" rx="2" fill="#2a303c" stroke="#3a4558" stroke-width="1.2"/>` +
		`<rect x="` + i2s(x+4) + `" y="` + i2s(y+4) + `" width="28" height="16" rx="1.5" fill="none" stroke="#3a4558" stroke-width="1"/>` +
		`<rect x="` + i2s(x+36) + `" y="` + i2s(y+5) + `" width="5" height="14" rx="1.5" fill="#3d4556"/>` +
		`<circle cx="` + i2s(x+38) + `" cy="` + i2s(y+3) + `" r="1.3" fill="#4a5162"/></g>`
}
