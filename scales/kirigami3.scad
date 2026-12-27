// Interlocking kirigami scale strips, nested on one print plate.
// Every row is a separate, whole strip: full necks on top, full rounds
// at the bottom, and square end tabs, so there is nothing to trim.
// All dimensions in mm.

/* [What to make] */
part = "plate";          // [plate:Full plate, strip:One test strip]
test_scales = 4;         // [1:1:24]

/* [Plate] */
max_x = 255;
max_y = 255;
columns = 0;             // scales in the longer rows, 0 = as many as fit
rows = 0;                // 0 = as many as fit

/* [Scale shape] */
scale_width = 16;
pitch = 20;              // centre to centre; the leftover gap is the neck width
straight = 7;            // straight side, from slit root to centre of the round
row_pitch = 18;
slit_depth = 4.5;        // slit beside each scale, measured from its root
cut_width = 0.8;         // clearance between neighbouring parts
thickness = 0.4;

/* [Hidden] */
$fn = 96;
eps = 0.01;

// ---- Derived ----
r   = scale_width / 2;
gap = pitch - scale_width;
h   = cut_width / 2;
r_in  = r - h;                     // round bottom of a scale
r_out = r + h;                     // scoop that clears the row above
end_tab = gap - h;                 // stops on the next scale's cut line
scoop_y  = straight - row_pitch;   // centre of the row above's rounds
neck_top = slit_depth - row_pitch + h;
band_bot = slit_depth - h;

function strip_w(n) = 2 * end_tab + n * pitch - gap;
strip_h = straight + r_in - neck_top;

fit_cols = floor((max_x - strip_w(0)) / pitch + 1e-6);
fit_rows = 1 + floor((max_y - strip_h) / row_pitch + 1e-6);
n_cols = columns > 0 ? columns : fit_cols;
n_rows = rows > 0 ? rows : fit_rows;
plate_w = strip_w(n_cols);
plate_h = strip_h + (n_rows - 1) * row_pitch;

assert(gap > 2 * cut_width, "pitch is too small: the necks would vanish");
assert(slit_depth <= straight - h, "slit_depth must be less than straight");
assert(slit_depth > cut_width, "slit_depth must be more than cut_width");
assert(row_pitch > straight + r_out, "row_pitch is too small: slits would reach the row above");
if (part == "plate") {
    assert(n_cols >= 2 && n_rows >= 1, "scales are too large for the plate");
    assert(plate_w <= max_x && plate_h <= max_y, "columns or rows exceed the plate size");
    echo(str("Plate ", plate_w, " x ", plate_h, " mm: ", n_rows, " rows, ",
             n_cols, " and ", n_cols - 1, " scales"));
}

// ---- Shapes (drawn with Y pointing down, y = 0 at the slit roots) ----

// One hanging scale: straight sides and a round bottom
module scale_lobe() {
    translate([-r_in, 0]) square([2 * r_in, straight]);
    intersection() {
        translate([0, straight]) circle(r_in);
        translate([-r, 0]) square([2 * r, straight + r]);
    }
}

// Clearance for a scale of the row above
module scoop() {
    translate([0, scoop_y]) circle(r_out);
    translate([-r_out, neck_top - 1]) square([2 * r_out, scoop_y - neck_top + 1]);
}

// One strip of n scales; the first scale is centred on x = 0
module strip(n) {
    difference() {
        translate([-r - end_tab, neck_top])
            square([strip_w(n), band_bot - neck_top]);
        for (i = [0 : n]) translate([(i - 0.5) * pitch, 0]) scoop();
        // slits on both sides of every scale
        for (i = [0 : n - 1], s = [-1, 1])
            translate([i * pitch + s * r - h, 0]) square([cut_width, band_bot + eps]);
    }
    for (i = [0 : n - 1]) translate([i * pitch, 0]) scale_lobe();
}

// ---- Output ----

// Place strips in the positive corner, right way up
module place(total_h, row = 0) {
    translate([r + end_tab + (row % 2) * pitch / 2, total_h + neck_top - row * row_pitch])
        mirror([0, 1]) children();
}

// Every second row, starting at first
module plate_rows(first, step) {
    for (row = [first : step : n_rows - 1])
        place(plate_h, row) strip(n_cols - row % 2);
}

if (part == "strip") {
    linear_extrude(thickness) place(strip_h) strip(test_scales);
} else if ($preview) {
    // two colours, for looking at (F5)
    color("indianred") linear_extrude(thickness) plate_rows(0, 2);
    if (n_rows > 1) color("firebrick") linear_extrude(thickness) plate_rows(1, 2);
} else {
    // one extrusion, so a full render (F6) takes seconds, not minutes
    linear_extrude(thickness) plate_rows(0, 1);
}
