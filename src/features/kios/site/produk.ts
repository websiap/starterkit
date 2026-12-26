// The product page's script, loaded only while a flash sale runs there.
import { countdown } from './flash'

const box = document.getElementById('k-flash')
if (box) countdown(box, () => location.reload())
