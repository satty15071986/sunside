#!/bin/sh
# Rebuilds the Akash icon (crescent Moon + stars) for the web and the Android app.
# Needs rsvg-convert (librsvg). Run from the repo root: sh tools/build-icons.sh
set -e
BG='#0b1a33'
# The mark, drawn on a 64×64 grid centred on 32,32 (crescent cut with a mask, so it works on any background)
MARK='<defs><mask id="cut"><rect width="64" height="64" fill="#fff"/><circle cx="36.5" cy="27.5" r="14.5" fill="#000"/></mask></defs>
<circle cx="29" cy="34" r="17" fill="#f4e7c3" mask="url(#cut)"/>
<path d="M47 13 l1.6 4.4 l4.4 1.6 l-4.4 1.6 l-1.6 4.4 l-1.6 -4.4 l-4.4 -1.6 l4.4 -1.6 Z" fill="#ffd89b"/>
<circle cx="50.5" cy="35" r="1.7" fill="#cfe0ff"/><circle cx="12" cy="51" r="1.8" fill="#ffffff"/><circle cx="16" cy="14" r="1.3" fill="#cfe0ff"/>'
OUT=android/app/src/main/res
T=$(mktemp -d)

# Web icon (rounded square)
printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="%s"/>%s</svg>\n' "$BG" "$MARK" > icon.svg
# Android legacy square + round icons
printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="%s"/>%s</svg>' "$BG" "$MARK" > $T/sq.svg
printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" fill="%s"/>%s</svg>' "$BG" "$MARK" > $T/rd.svg
# Adaptive foreground: 108-unit canvas, mark kept inside the 66-unit safe circle
printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108"><g transform="translate(23 23) scale(0.97)">%s</g></svg>' "$MARK" > $T/fg.svg
for d in mdpi:48:108 hdpi:72:162 xhdpi:96:216 xxhdpi:144:324 xxxhdpi:192:432; do
  n=${d%%:*}; r=${d#*:}; s=${r%%:*}; f=${r#*:}
  rsvg-convert -w $s -h $s $T/sq.svg -o $OUT/mipmap-$n/ic_launcher.png
  rsvg-convert -w $s -h $s $T/rd.svg -o $OUT/mipmap-$n/ic_launcher_round.png
  rsvg-convert -w $f -h $f $T/fg.svg -o $OUT/mipmap-$n/ic_launcher_foreground.png
done
# Splash screens: navy page with the mark in the middle
for p in $OUT/drawable/splash.png $OUT/drawable-*/splash.png; do
  W=$(python3 -c "from PIL import Image;print(Image.open('$p').size[0])"); H=$(python3 -c "from PIL import Image;print(Image.open('$p').size[1])")
  M=$(( (W < H ? W : H) / 4 ))
  printf '<svg xmlns="http://www.w3.org/2000/svg" width="%s" height="%s"><rect width="100%%" height="100%%" fill="%s"/><svg x="%s" y="%s" width="%s" height="%s" viewBox="0 0 64 64">%s</svg></svg>' \
    $W $H "$BG" $(( (W - M) / 2 )) $(( (H - M) / 2 )) $M $M "$MARK" > $T/sp.svg
  rsvg-convert $T/sp.svg -o $p
done
rm -rf $T
echo icons built
