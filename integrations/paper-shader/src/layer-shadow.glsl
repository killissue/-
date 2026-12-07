// Positive signed distance is outside the caster. Softness and opacity are independent.
float layerShadow(float signedDistance, float softness, float opacity) {
  return (1.0 - smoothstep(-0.006, max(0.007, softness), signedDistance)) * clamp(opacity, 0.0, 1.0);
}
#pragma glslify: export(layerShadow)
