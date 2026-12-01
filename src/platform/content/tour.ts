// The Chart Room's tour, as its script has it (public/data/tutorial/tutorial.json, or a pack's `tutorial`):
// the schema the tour reads it by and the narrative editor edits it with.
import { Type, type Static } from '@sinclair/typebox';
import { doc } from '../../kernel';

/** A step of the tour, as its script (public/data/tutorial/tutorial.json, or a pack's `tutorial`) has it. */
export const TourStepSchema = Type.Object({
  id: Type.String(),
  who: Type.String(),
  title: Type.String(),
  text: Type.String(),
  target: Type.Optional(
    doc(Type.String(), 'A CSS selector: the part of the room to light (missing: the card sits in the middle).'),
  ),
  open: Type.Optional(doc(Type.String(), 'A Chart Room card to open first (when the top bar offers it).')),
  image: Type.Optional(doc(Type.String(), 'A picture from public/art/.')),
  road: Type.Optional(doc(Type.Array(Type.String()), "The road of the farm's life, as pictures from public/art/.")),
  demo: Type.Optional(doc(Type.String(), "'draft': the Chief Engineer lays a draft if the chart is empty.")),
  only: Type.Optional(doc(Type.String(), "'lease': only in the lease round; 'after': only once it is over.")),
});

export type TourStep = Static<typeof TourStepSchema>;

/** The tour's script: its steps (and anything else it notes, `_about`, the voices). */
export const TourFile = Type.Object({ steps: Type.Array(TourStepSchema) });
