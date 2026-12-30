/** Heights with an h* variant in globals.css: html[data-h] lists those the screen is at most as high as. */
const STEPS = [500, 620, 680, 700, 720, 740, 760, 800, 820, 950];

/**
 * Runs in <head> before the first paint. Sets --svh (1% of the screen height) and html[data-h], which the shop's sizes use.
 * On a touch screen only a new width (the phone was turned) counts: a new height alone is the browser's bars hiding or the
 * keyboard opening, and following it would resize the page while the customer scrolls or types.
 */
export const screenHeightScript = `(function(){var d=document.documentElement,w=0,set=function(force){var W=d.clientWidth,H=d.clientHeight;if(!H||(force!==true&&W===w&&matchMedia('(pointer:coarse)').matches))return;w=W;d.style.setProperty('--svh',H/100+'px');d.setAttribute('data-h',${JSON.stringify(STEPS)}.filter(function(s){return H<=s}).join(' '))};set(true);addEventListener('resize',set);addEventListener('orientationchange',function(){setTimeout(function(){set(true)},350)})})();`;
