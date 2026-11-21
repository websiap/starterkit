// The public page frame (usecase/event site/Document.tsx pattern): organization header, muted page background,
// centered content, footer. A page puts its content in <main id="public" data-wide>; this file adds the rest.
document.addEventListener('DOMContentLoaded', () => {
  const main = document.getElementById('public')
  document.body.classList.add('min-h-screen', 'bg-muted/40', 'text-foreground', 'antialiased')
  main.classList.add('mx-auto', 'max-w-5xl', 'px-4', 'py-8')
  main.insertAdjacentHTML('beforebegin', `<header class="border-b bg-background print:hidden">
    <div class="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
      <a href="pub-beranda.html" class="flex items-center gap-2 font-semibold tracking-tight"><span class="flex size-8 items-center justify-center rounded-md bg-primary text-sm font-bold text-primary-foreground">Y</span>Yayasan Amal Sejahtera</a>
      <nav class="flex items-center gap-4 text-sm text-muted-foreground"><a href="pub-beranda.html" class="hidden hover:text-foreground sm:inline">Kampanye</a><a href="masuk.html" class="hover:text-foreground">Masuk</a></nav>
    </div></header>`)
  main.insertAdjacentHTML('afterend', `<footer class="mx-auto max-w-5xl px-4 pb-24 text-sm text-muted-foreground print:hidden lg:pb-10">© Yayasan Amal Sejahtera · <a href="#" class="underline">Kebijakan privasi</a></footer>`)
  P.icons()
})
