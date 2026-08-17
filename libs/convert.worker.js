/*
 * DXT1/DXT5 compression worker.
 *
 * CLASSIC worker, deliberately NOT an ES module and deliberately NOT strict:
 * `dxt.js` relies on sloppy-mode implicit globals and would throw under
 * `"use strict"`. See ./README.md before changing anything here.
 *
 * Message contract: src/app/core/vtf/worker/worker-protocol.ts
 * Compression loop transcribed from the original VTF-Editor convert.js.
 */

importScripts('dxt.js');

var DXT1 = 13;
var DXT5 = 15;

/* Scratch buffers, reused across messages exactly like the original did. */
var bufsrc = new Int32Array(16); // 4x4 pixels, packed ARGB
var bufsrcalpha = new Uint8Array(16); // 4x4 alpha bytes (DXT5 only)
var bufout = new Int32Array(2); // one compressed half-block
var bufprv = new Uint8Array(64); // decompressed preview of the block, BGRA

/**
 * Maps the UI quality level (0..3) onto dxt.js's global tunables.
 * These are plain assignments to `var`s declared by dxt.js; they are read
 * live at call time, so they must be set before every compression run.
 */
function applyQuality(quality) {
  m_nRefinementSteps = quality;
  m_nRefinementStepsAlpha = quality + 1;
  m_b3DRefinement = quality == 3;
  m_bUseAdaptiveWeighting = quality > 1;
  m_nCompressionSpeed = quality == 0 ? CMP_Speed_Fast : CMP_Speed_Normal;
  m_nCompressionSpeedAlpha = quality == 1 ? CMP_Speed_Fast : CMP_Speed_Normal;
  if (quality == 3) {
    m_nRefinementSteps -= 1;
  }
}

/**
 * Compresses one strip of RGBA pixels.
 *
 * @param {Uint8ClampedArray} pixels RGBA8, width * height * 4 bytes.
 * @param {number} width  Row stride in pixels; must be a multiple of 4.
 * @param {number} height Strip height in pixels; must be a multiple of 4.
 * @param {number} format DXT1 (13) or DXT5 (15).
 * @param {boolean} wantPreview Write the decompressed pixels back into `pixels`.
 * @returns {Int32Array} Compressed blocks, little-endian dwords.
 */
function compressStrip(pixels, width, height, format, wantPreview) {
  var isDxt1 = format == DXT1;
  var out = new Int32Array((width * height) / (isDxt1 ? 8 : 4));
  var blockPosition = 0;
  var position = 0;
  var x, y, i, j;

  for (j = 0; j < height / 4; j++) {
    // rows of blocks
    for (i = 0; i < width / 4; i++) {
      // columns of blocks
      for (y = 0; y < 4; y++) {
        for (x = 0; x < 4; x++) {
          position = x * 4 + 16 * i + width * 16 * j + width * 4 * y;
          bufsrc[x + y * 4] =
            (pixels[position + 3] << 24) +
            (pixels[position] << 16) +
            (pixels[position + 1] << 8) +
            pixels[position + 2];
        }
      }

      if (!isDxt1) {
        // DXT5 stores the 8 alpha bytes before the colour block.
        for (y = 0; y < 4; y++) {
          for (x = 0; x < 4; x++) {
            position = x * 4 + 16 * i + width * 16 * j + width * 4 * y;
            bufsrcalpha[x + y * 4] = pixels[position + 3];
          }
        }
        CompressAlphaBlock(bufsrcalpha, bufout, bufprv);
        out.set(bufout, blockPosition);
        blockPosition += 2;
      }

      CompressRGBBlock(
        bufsrc,
        bufout,
        CalculateColourWeightings(bufsrc),
        isDxt1,
        isDxt1,
        127,
        bufprv,
      );

      if (wantPreview) {
        // bufprv comes back as BGRA; write it out as RGBA.
        for (y = 0; y < 4; y++) {
          for (x = 0; x < 4; x++) {
            position = x * 4 + 16 * i + width * 16 * j + width * 4 * y;
            pixels[position] = bufprv[(x + y * 4) * 4 + 2];
            pixels[position + 1] = bufprv[(x + y * 4) * 4 + 1];
            pixels[position + 2] = bufprv[(x + y * 4) * 4];
            pixels[position + 3] = bufprv[(x + y * 4) * 4 + 3];
          }
        }
      }

      out.set(bufout, blockPosition);
      blockPosition += 2;
    }
  }

  return out;
}

onmessage = function (e) {
  var req = e.data;

  try {
    var pixels = new Uint8ClampedArray(req.pixels);

    applyQuality(req.quality);

    var blocks = compressStrip(
      pixels,
      req.width,
      req.stripHeight,
      req.format,
      !!req.wantPreview,
    );

    var res = {
      jobId: req.jobId,
      stripIndex: req.stripIndex,
      blocks: blocks.buffer,
    };
    var transfer = [blocks.buffer];

    if (req.wantPreview) {
      res.preview = pixels.buffer;
      transfer.push(pixels.buffer);
    }

    postMessage(res, transfer);
  } catch (err) {
    postMessage({
      jobId: req && req.jobId,
      stripIndex: req && req.stripIndex,
      error: (err && err.stack) || String(err),
    });
  }
};
