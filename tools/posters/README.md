# Paint colours from The Army Painter's posters (v7.8)

How `js/paints-tap.js` was made, so it can be redone when the posters change. The posters are the PDFs on
thearmypainter.com → Downloads (the page is behind a browser check: open it in a browser, or with Playwright).

1. Speedpaint 2.0: `A3_Speedpaint_2.0_All_Colours_Poster_web.pdf` is one picture. `pdfimages -j <pdf> spimg`, then
   `python3 speedpaint.py spimg-000.jpg sp.json sp_check.jpg`. Each paint's swatch is a cube; the script samples its
   top, left and right faces at fixed grid positions (names typed in from the poster; check `sp_check.jpg`: the
   magenta squares must sit inside the faces). The poster's "Tidal Navy" is "Tidal Wave" in the shop. Since v7.9 the
   colours come from the painted heads instead (step 4); `sp.json` still gives the names and order.
2. Warpaints Fanatic: `A3_All_Warpaints_Fanatic_Poster.pdf` has real text. `pdftotext -bbox <pdf> fan.html`,
   `pdftoppm -r 150 -png <pdf> fanH`, then `python3 fanatic.py fan.html fanH-1.png fan.json fan_check.png`: words are
   grouped into one name per hexagon and the colour is sampled above and below the name.
3. `python3 heads.py spimg-000.jpg` cuts each paint's painted head out of the poster (h_NN.png) with a mask (m_NN.png;
   4 heads on the poster's lighter drips get a poor mask, so the scripts use Blinding Light's for those: the heads are
   one photo, lined up within a few pixels), then `python3 fromheads.py 5-20 50-70 90-98` takes each head's three
   colours (lightness percentile bands: shade, base, highlight) into sp_heads.json.
4. `python3 make-js.py` (in the folder with sp.json, sp_heads.json and fan.json) writes `paints-tap.js`: the Fanatic
   rows by height on the poster (effects 591, metallics 643, washes 695), Speedpaints' colours from sp_heads.json.

## Checking the look (v7.9)
`node render-check.js both 1 F "" '{"auto":1}'` paints the Blinding Light head (near white, like a primed model) with each
Speedpaint through the app, then `python3 compare.py 3F,1F` gives the colour difference (ΔE, Lab) from the poster's
own photo in the darkest, middle and lightest thirds of each head, and a sheet (poster | ours…); `python3 metal.py 3F`
measures the metallic look (local contrast: lightness minus a blurred copy, 95th-5th percentile spread).
Results (mean ΔE): cube colours with the usual finish 13.6 (highlights 12 lighter on the poster); head colours, usual
finish 6.6; + finish shade 0.8 / wash 0.25 / highlight 0.7 (metallic 0.3): 2.9 (base only with that finish: 9.6, so
the 3 colours matter). Metallic heads: local contrast poster 42.6, ours 44.6 (non-metallic paints: poster 31.1, ours
30.8; the metallic paints rendered without the metallic finish: 38.4, and with highlight 0.7: 52.7).
