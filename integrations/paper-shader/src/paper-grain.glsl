// Material-coordinate noise: the grain follows each sheet, not the screen.
float paperGrain(vec2 position, vec2 density) {
  vec2 cell = floor(position * density);
  return fract(43758.54 * sin(dot(cell, vec2(63.19, 105.77))));
}
#pragma glslify: export(paperGrain)
