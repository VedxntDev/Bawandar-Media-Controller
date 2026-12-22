# Bawandar website design

## Opening screen

Lead with “Every tab. One remote.” Explain what happens to music when a video or call starts. Keep one install action in the opening view. Once it scrolls above the viewport, the header carries that action.

The ASCII tornado is the only moving illustration above the fold. Keep the left side of the landscape quiet for the headline. On narrow screens the funnel sits above the copy. Keep its motion control separate from installation.

## Type and colour

Use Geist for headings, copy, labels and controls. Set “One remote.” in Geist Pixel Square in the opening and closing headings. This echoes the ASCII artwork. Keep the opening headline on two lines with the second in a softer tone. Keep paragraphs short enough to scan beside the artwork.

| Role | Dark | Light |
| --- | --- | --- |
| Background | #07090D | #FCFDFF |
| Panels | #0E121A | #F4F7FC |
| Text and primary action | #F7F9FD | #0C1220 |
| Supporting text | #ABB6C7 | #515C71 |
| Active controls and links | #9EC9FF | #225BB9 |
| Dividers | #242B37 | #D9E1EE |

Use the shared variables in [style.css](docs/style.css). Give active controls a text label or a change of shape as well as colour.

## Interaction

Keep the video and interactive demo together in Features. Each card demonstrates a specific action on the same simulated tabs. Let people try the controls silently and enable sound explicitly. Respect reduced motion, preserve the still artwork and stop offscreen animation.

Before publishing, check both themes on a phone and laptop, navigate with the keyboard and run the [website tests](tests/website.cjs).
