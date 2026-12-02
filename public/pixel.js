/* Meta Pixel — substitui PIXEL_ID pelos teus IDs (podes ter um por mercado). */
(function () {
  var market = (new URLSearchParams(location.search).get("market")) || "pt";
  var PIXELS = {
    pt: "",   // ex: "1234567890123456"
    br: "",
    es: "",
  };
  var pid = PIXELS[market];
  if (!pid) {
    // Sem pixel configurado; expõe stub para o checkout.js não crashar.
    window.fbTrack = function () {};
    return;
  }
  !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
  n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
  n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
  t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
  document,'script','https://connect.facebook.net/en_US/fbevents.js');
  fbq('init', pid);
  fbq('track', 'PageView');
  window.fbTrack = function(name, params){ try { fbq('track', name, params || {}); } catch(e){} };
})();
