/** Dibujo por rubro mientras el producto no tenga foto. Un rubro nuevo usa la caja. */
const DIBUJOS: Record<string, string> = {
  videojuego: 'M34 18h52a4 4 0 0 1 4 4v76a4 4 0 0 1-4 4H34a4 4 0 0 1-4-4V22a4 4 0 0 1 4-4z M38 18v84 M46 30h36 M46 90h20 M64 44l17 30H47z',
  consola: 'M46 14h28a5 5 0 0 1 5 5v78H41V19a5 5 0 0 1 5-5z M60 14v83 M34 105h52 M41 97l-7 8 M79 97l7 8 M68 28v14',
  accesorio: 'M38 36h44c14 0 20 10 23 26l3 16c2 12-12 16-19 6l-9-12H40l-9 12c-7 10-21 6-19-6l3-16c3-16 9-26 23-26z M34 45v12 M28 51h12 M86 43a3 3 0 1 0 .01 0z M86 54a3 3 0 1 0 .01 0z M48 58a5 5 0 1 0 .01 0z M72 58a5 5 0 1 0 .01 0z',
  electronico: 'M22 72V60a38 38 0 0 1 76 0v12 M22 66h8a5 5 0 0 1 5 5v22a5 5 0 0 1-5 5h-3a9 9 0 0 1-9-9V70a4 4 0 0 1 4-4z M98 66h-8a5 5 0 0 0-5 5v22a5 5 0 0 0 5 5h3a9 9 0 0 0 9-9V70a4 4 0 0 0-4-4z M27 98c2 8 10 10 22 10',
}
const CAJA = 'M60 18l38 20v44l-38 20-38-20V38z M22 38l38 20 38-20 M60 58v44'

export const Dibujo = ({ rubro }: { rubro: string }) => <svg className="dibujo" viewBox="0 0 120 120" aria-hidden><path d={DIBUJOS[rubro] ?? CAJA} /></svg>
