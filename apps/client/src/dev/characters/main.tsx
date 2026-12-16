import '@btb/ui/styles.css';
import { CharacterGallery, characterSheet } from '@btb/ui';
import { render } from 'preact';
import { loadBundledContent } from '../../app/content';

/**
 * The character gallery (C5a+): a development page that shows the read-only sheet of every
 * public player character with a `character` section, so the four C4 demonstration characters
 * can be reviewed before character selection exists (C5d). Not part of the game; nothing here
 * starts a session or changes state.
 */
const root = document.getElementById('gallery');
if (!root) throw new Error('characters.html is missing #gallery');
const content = loadBundledContent();
const sheets = [...content.creatures.values()]
  .filter((template) => template.kind === 'character' && template.character !== undefined)
  .sort((a, b) => a.id.localeCompare(b.id))
  .map((template) => characterSheet(template.id, template, content));
render(<CharacterGallery sheets={sheets} />, root);
