# Peso Calc

A phone-sized calculator for Mexican pesos and US dollars. Add up amounts, see the
total in the other currency at a daily exchange rate, add a tip from four preset
cards, and look back at a history of past answers.

It is one page, `index.html`, with no build step. Open it in a browser, or serve
this folder with any static web host.

- **Rate:** a daily mid-market rate from free public sources, kept on the device
  between visits. A rate can also be typed in.
- **History:** saved in the browser on the device, when `=` is pressed or a sum is
  cleared with `C`.
- **Home screen:** on a phone, the browser's "Add to Home Screen" opens it full screen
  like an app. iPhone visitors see a one-time tip on how. `sw.js` keeps a copy on the
  device so it still opens without a signal, with the last rate it had.

## Tests

```
node tests/calc.test.js index.html
npm install jsdom && node tests/ui.test.js index.html
```
