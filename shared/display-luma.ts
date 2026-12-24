// Same SDR display-code Y′ proxy used by the rendered-frame visual calibration.
// This is not linear-light luminance and is not an aesthetic/contrast grade.
export function displayLumaCode(r:number,g:number,b:number){return .2126*r+.7152*g+.0722*b;}
