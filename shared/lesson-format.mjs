export function fitsLessonFormat(rule, declared=[], formats=[]) {
  const onlyWide=formats.length===1&&formats[0]==="wide";
  const onlyVertical=formats.length===1&&formats[0]==="vertical";
  const taggedVertical=(declared.some(x=>/^(竖屏|纵屏|vertical|portrait|9:16)$/i.test(x.trim()))&&/竖屏|纵屏|vertical|portrait|9:16/i.test(rule))||
    /竖屏专用|仅适用于竖屏/.test(rule);
  const taggedWide=(declared.some(x=>/^(横屏|宽屏|wide|landscape|16:9)$/i.test(x.trim()))&&/横屏|宽屏|wide|landscape|16:9/i.test(rule))||
    /横屏专用|仅适用于横屏/.test(rule);
  return !((onlyWide&&taggedVertical&&!taggedWide)||(onlyVertical&&taggedWide&&!taggedVertical));
}
