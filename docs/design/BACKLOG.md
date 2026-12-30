# Design backlog

For contributors and agents drawing the next design pass. [All docs](../README.md).

What is still to be drawn, and what is drawn and still to be built. Each entry is one issue and what
is recommended for it; once it is built, the entry is deleted. An entry marked **DRAWN** needs no
drawing: what it says here is the drawing, in words, and it is built from that in the new look
(`LOOK.md`).

An entry marked **DEFECT** is a fault in what a pass drew: two drawings that contradict each other,
one that disagrees with what is already built, or a state that was never drawn. Defects are drawn
before anything else, and nothing is built from a drawing that carries one: a surface built from an
incomplete drawing is built twice.

A new drawing goes in `surfaces.js`, beside what it belongs with, and takes its values from
`window.css`.

## A scrubber for the grid · DRAWN

#72. A large folder scrolls with a slim scrollbar, and reaching the middle of forty thousand pictures
with it is slow. This one is to consider, not to do: build it only if the largest folders still feel
unnavigable once the rest is built.

A channel 16px wide at the grid's edge, there only when the folder is more than a screenful, in place
of the scrollbar and never beside it, since two tracks at one edge answer one question twice. Its
thumb is as wide as the channel and square, its length what is on screen, never under 28px, and its
position where you are. At rest the thumb shows alone; under the pointer the channel takes a ground;
a press anywhere jumps there. Held, a plate beside the thumb says the date and the file's number:
"June 2024", an upright line, then "18,240". The thumb takes the scrollbar's own colours and black
outline (LOOK.md "The filmstrip and scrollbars").

Not drawn: paging by keyboard, the wheel and touch, which replacing the scrollbar means owning.
