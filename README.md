# Cutest Kitten Picture Showdown

A tiny cream-and-orange tabby kitten sitting in warm sunlight, paws by a red ball of yarn, watching a little butterfly flutter past its nose.

[![make.fun](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115.svg)](https://make.fun/c/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)
[![rank](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/yhb1688168-beep/cutest-kitten-picture/rank.svg)](https://make.fun/c/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)
[![reward](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/yhb1688168-beep/cutest-kitten-picture/reward.svg)](https://make.fun/c/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)

## How it works

`main.ts` draws the picture procedurally — every pixel comes from its own
drawing code (soft shapes with signed-distance anti-aliasing) into a
1024×1024 RGBA buffer, then encodes a PNG by hand with Node's built-ins
(`node:zlib` deflate + CRC32). No network, no assets, no dependencies.

Run it:

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```

It writes `out/entry.png` (1024×1024, under 1 MiB).
