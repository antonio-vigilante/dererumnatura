// Genera il PDF di un libro: traduzione italiana, poi testo latino, poi Guida
// alla lettura, con titoli e immagine di copertina come nella home del sito.
// Formato 150x200 mm (3:4): a schermo intero su un tablet, stampabile.
//
//   node scripts/genera-pdf.mjs 2      -> pdf/libro-secondo.tex
//   (poi tre passaggi di lualatex dentro pdf/)
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { nomiLuoghi } from '../src/data/nomi-luoghi.ts';
import { bibliografia, sezioniBibliografia } from '../src/data/bibliografia.ts';
import { numeraVersi } from '../src/lib/versi.ts';

const libro = Number(process.argv[2] ?? 2);
const ordinali = ['primo', 'secondo', 'terzo', 'quarto', 'quinto', 'sesto'];
const romano = ['I', 'II', 'III', 'IV', 'V', 'VI'][libro - 1];
const ordinale = ordinali[libro - 1];
if (!ordinale) throw new Error('Indicare il numero del libro, da 1 a 6');

// Anno di pubblicazione e DOI assegnati da Zenodo, per numero di libro.
const ANNO = { 1: 2025, 2: 2026 }[libro] ?? new Date().getFullYear();
const RIVEDUTA = { 1: 2026 }[libro]; // anno della revisione, se c'è
const DOI = { 1: '10.5281/zenodo.25525313', 2: '10.5281/zenodo.25524306' }[libro] ?? '';

const cartella = path.resolve('src/content/passi');
const passi = fs
  .readdirSync(cartella)
  .filter((f) => f.endsWith('.md'))
  .map((f) => {
    const m = fs.readFileSync(path.join(cartella, f), 'utf8').replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    return { id: f.replace(/\.md$/, ''), ...yaml.load(m[1]), guida: m[2].trim() };
  })
  .filter((p) => p.libro === libro && !p.bozza)
  .sort((a, b) => a.ordine - b.ordine);

const avvisi = [];
const anc = (s) => String(s).replace(/[^a-zA-Z0-9]/g, '-');
const range = (p) => String(p.versi).replace(/^0+/, '').replace('-', '--');

// ---------------------------------------------------------- testo -> TeX --

const esc = (s) =>
  String(s)
    .replace(/\\/g, '\uE000')
    .replace(/([&%$#_{}])/g, '\\$1')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}')
    .replace(/\uE000/g, '\\textbackslash{}')
    .replace(/⟨/g, '\\ang{⟨}')
    .replace(/⟩/g, '\\ang{⟩}')
    .replace(/'/g, '’');

const virgolette = (s) => s.replace(/(^|[\s(\[{«“—–*])"/g, '$1“').replace(/"/g, '”');
const uncinate = (s) =>
  s.replace(/\\?[<〈]/g, '⟨').replace(/\\?[>〉]/g, '⟩').replace(/\\(?=\S)/g, '');

function conToken(fn) {
  const tok = [];
  const push = (x) => `\uE001${tok.push(x) - 1}\uE002`;
  let t = esc(fn(push));
  while (/\uE001\d+\uE002/.test(t)) t = t.replace(/\uE001(\d+)\uE002/g, (_, i) => tok[Number(i)]);
  return t;
}

const bibUsate = new Set();

function inline(testo) {
  return conToken((push) =>
    virgolette(
      testo
        .replace(/<(em|i)>([\s\S]*?)<\/\1>/g, '*$2*')
        .replace(/(^|[\s(“"])_([^_\n]+)_(?=$|[\s),.;:”"])/g, '$1*$2*')
        .replace(/<sup>([\s\S]*?)<\/sup>/g, (_, x) => push(`\\textsuperscript{${esc(x)}}`)),
    )
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, et, url) => {
        const m = url.match(/#([a-z0-9]+)$/i);
        if (m && bibliografia.some((v) => v.chiave === m[1])) {
          bibUsate.add(m[1]);
          return push(`\\hyperlink{bib:${m[1]}}{${esc(et)}}`);
        }
        if (/^https?:/.test(url)) return push(`\\href{${url.replace(/([%#])/g, '\\$1')}}{${esc(et)}}`);
        avvisi.push(`link non risolto: ${url}`);
        return push(esc(et));
      })
      .replace(/\*\*([^*]+)\*\*/g, (_, x) => push(`\\textbf{${esc(x)}}`))
      .replace(/\*([^*\n]+)\*/g, (_, x) => push(`\\emph{${esc(x)}}`)),
  );
}

function guida(corpo) {
  return corpo
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\n(?=\d+\.\s)/g, '\n\n') // ogni punto di un elenco è un capoverso
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b) =>
      b.startsWith('>')
        ? `\\begin{quotation}\\noindent ${inline(b.replace(/^>\s?/gm, '').replace(/\n/g, ' '))}\\end{quotation}`
        : inline(b.replace(/\s*\n\s*/g, ' ')),
    )
    .join('\n\n');
}

// ---------------------------------------------------------------- versi ---

const nomi = new Map(); // chiave -> versi latini in cui ricorre
const nomiIt = new Map(); // chiave -> passi in cui ricorre nella traduzione
const etichettaVerso = (v) => v.marcatore?.match(/^\d+[a-z]?/i)?.[0] ?? String(v.n);

function versi(p, lingua) {
  const la = lingua === 'la';
  const tex = numeraVersi(p[la ? 'latino' : 'italiano'], p.versoIniziale).map((v) => {
    if (v.ancora === null) return '\\Lac';
    const testo = conToken((push) =>
      virgolette(
        uncinate(v.testo)
          .trim()
          .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, mostra, chiave) => {
            const k = (chiave || mostra).toLowerCase();
            const dove = la ? nomi : nomiIt;
            if (!dove.has(k)) dove.set(k, new Set());
            dove.get(k).add(la ? v.ancora : p);
            return push(`\\hyperlink{nome:${k}}{${esc(mostra)}}`);
          })
          .replace(/\s*\[(\d+)\]/g, (_, n) => {
            const nota = p.note?.find((x) => x.lingua === lingua && String(x.n) === n);
            if (!nota) {
              avvisi.push(`nota ${n} (${lingua}) mancante in ${p.id}`);
              return '';
            }
            nota.vista = true;
            contaNote += 1;
            return push(`\\footnote{${inline(nota.testo.trim().replace(/\s+/g, ' '))}}`);
          }),
      ),
    );
    const mostra = v.marcatore ?? (la && v.n % 5 === 0 ? String(v.n) : '');
    const segno = la ? `\\Segno{${etichettaVerso(v)}}\\hypertarget{v:${anc(v.ancora)}}{}` : '';
    return `\\V{${esc(mostra)}}{${segno}${testo}}`;
  });
  const titolo = la
    ? `\\TitoloLa{${anc(p.id)}}{${range(p)}}`
    : `\\TitoloIt{${anc(p.id)}}{${range(p)}}{${inline(p.titolo)}}`;
  return `${titolo}\n${tex.join('\n')}\n`;
}

let contaNote = 0;
const italiano = passi.map((p) => versi(p, 'it')).join('\n');
const latino = passi.map((p) => versi(p, 'la')).join('\n');
for (const p of passi)
  for (const n of p.note ?? []) if (!n.vista) avvisi.push(`nota ${n.n} (${n.lingua}) mai richiamata in ${p.id}`);

// ------------------------------------------------------------ in fondo ----

const corpoGuida = passi.map((p) => `\\TitoloGuida{${anc(p.id)}}{${range(p)}}{${inline(p.titolo)}}\n\n${guida(p.guida)}\n`).join('\n');

const tuttiNomi = new Set([...nomi.keys(), ...nomiIt.keys()]);
const indiceNomi = nomiLuoghi
  .filter((v) => tuttiNomi.has(v.chiave))
  .sort((a, b) => a.etichetta.localeCompare(b.etichetta, 'it'))
  .map((v) => {
    const la = [...(nomi.get(v.chiave) ?? [])].map((n) => `\\hyperlink{v:${anc(n)}}{${n}}`);
    const it = la.length ? [] : [...nomiIt.get(v.chiave)].map((p) => `\\hyperlink{it:${anc(p.id)}}{${range(p)}}`);
    return `\\Voce{\\hypertarget{nome:${v.chiave}}{${esc(v.etichetta)}}}{${[...la, ...it].join(', ')}}`;
  })
  .join('\n');
for (const k of tuttiNomi) if (!nomiLuoghi.some((v) => v.chiave === k)) avvisi.push(`nome senza voce: ${k}`);

bibUsate.add('bailey1947');
function voceBib(v) {
  const parti = [esc(v.autore), `\\emph{${esc(v.titolo)}}`];
  if (v.raccolta ?? v.rivista) parti.push(`in \\emph{${esc(v.raccolta ?? v.rivista)}}`);
  if (v.curatore) parti.push(/a cura di/i.test(v.curatore) ? esc(v.curatore) : `a cura di ${esc(v.curatore)}`);
  for (const x of [v.volume, v.editore, v.luogo]) if (x) parti.push(esc(x));
  parti.push(esc(v.anno));
  if (v.pagine) parti.push(`${/^\d+$/.test(v.pagine) ? 'p' : 'pp'}.~${esc(v.pagine)}`);
  return virgolette(`${parti.join(', ')}${v.nota ? ` (${esc(v.nota)})` : ''}.`);
}
const cognome = (v) => v.cognome ?? v.autore.split(' ').at(-1);
const bib = sezioniBibliografia
  .map((s) => {
    const voci = bibliografia
      .filter((v) => v.sezione === s.chiave && bibUsate.has(v.chiave))
      .sort((a, b) => cognome(a).localeCompare(cognome(b), 'it') || a.anno - b.anno);
    return voci.length ? `\\SezioneBib{${esc(s.etichetta)}}\n${voci.map((v) => `\\Bib{${v.chiave}}{${voceBib(v)}}`).join('\n')}` : '';
  })
  .join('\n');

const sommario = passi.map((p) => `\\Somm{${anc(p.id)}}{${range(p)}}{${inline(p.titolo)}}`).join('\n');

// Le stesse sigle della pagina /sigle del sito.
const sigle = [
  ['G', 'Schedae Gottorpienses'],
  ['O', 'Codice Oblongus'],
  ['O\\textsuperscript{1}', 'Codice Oblongus corretto dal copista Dungal'],
  ['Q', 'Codice Quadratus'],
  ['U', 'Schedae Vindobonenses posteriores'],
  ['V', 'Schedae Vindobonenses priores'],
].map(([s, d]) => `\\Sigla{${s}}{${d}}`).join('\n');

// ------------------------------------------------------------ documento ---

const Ordinale = ordinale[0].toUpperCase() + ordinale.slice(1);
const tex = String.raw`% Generato da scripts/genera-pdf.mjs: non modificare a mano.
\documentclass[11pt,twoside]{book}
\usepackage[paperwidth=150mm,paperheight=200mm,inner=21mm,outer=19mm,top=20mm,textheight=446pt,headsep=6mm,headheight=14pt,footskip=9mm]{geometry}
\usepackage{fontspec}
\setmainfont{EBGaramond}[Extension=.otf,UprightFont=*-Regular,ItalicFont=*-Italic,BoldFont=*-SemiBold,BoldItalicFont=*-SemiBoldItalic,Numbers=OldStyle]
\newfontfamily\epigrafe{Cinzel}[Extension=.ttf,UprightFont=*-Regular,BoldFont=*-Bold]
\newfontfamily\titoli{Alegreya}[Extension=.otf,UprightFont=*-Regular,ItalicFont=*-Italic]
\newfontfamily\maiuscoletto{AlegreyaSC}[Extension=.otf,UprightFont=*-Regular]
\newfontfamily\simboli{Cambria Math}
\usepackage[latin,main=italian]{babel}
\usepackage{microtype,xcolor,graphicx,tikz,needspace}
\definecolor{rubrica}{HTML}{1F4494}
\definecolor{tenue}{HTML}{5F5B55}
\usepackage{fancyhdr,multicol}
\usepackage[hidelinks,bookmarksopen=true,bookmarksopenlevel=0]{hyperref}
\hypersetup{pdftitle={La natura delle cose. Libro ${ordinale}},pdfauthor={Tito Lucrezio Caro},pdfsubject={Traduzione e guida alla lettura di Antonio Vigilante},pdflang={it}}
\makeatletter
\renewcommand\normalsize{\@setfontsize\normalsize{11.2}{13.8}}
\renewcommand\footnotesize{\@setfontsize\footnotesize{8.8}{10.8}}
\normalsize
\parindent=1.2em \parskip=0pt \topskip=11pt
\raggedbottom
\widowpenalty=10000 \clubpenalty=10000
\emergencystretch=1.5em
\newcommand\ang[1]{\iffontchar\font\expandafter${'`'}\string#1 #1\else{\simboli #1}\fi}
\newcommand\atomo[1]{\begin{tikzpicture}[x=1cm,y=1cm,scale=#1,line width=.55pt,draw=rubrica]
  \fill[rubrica] (0,0) circle (.16);\foreach \a in {0,60,120} \draw[rotate=\a] (0,0) ellipse (1 and .42);\end{tikzpicture}}

\pagestyle{fancy}\fancyhf{}
\renewcommand\headrulewidth{0pt}
\newcommand\testaD{}
\fancyhead[LE]{\footnotesize\color{tenue}\emph{La natura delle cose}, libro ${ordinale}}
\fancyhead[RO]{\footnotesize\color{tenue}\testaD}
\fancyfoot[LE,RO]{\small\thepage}
\fancypagestyle{plain}{\fancyhf{}\fancyfoot[LE,RO]{\small\thepage}}
\renewcommand\footnoterule{\kern-3pt\hrule width 3cm height .3pt\kern 4pt}
\renewcommand\@makefnmark{\hbox{\textsuperscript{\color{rubrica}\@thefnmark}}}
\renewcommand\@makefntext[1]{\leftskip=0pt\parindent=0pt\hangindent=0pt\noindent{\color{rubrica}\@thefnmark}\enspace #1}

% Versi
\newenvironment{Versi}{\parindent=0pt\leftskip=9mm\interfootnotelinepenalty=10000 }{\par}
\newcommand\V[2]{{\leavevmode\hangindent=2em\hangafter=1\llap{\footnotesize\color{tenue}#1\hspace{1em}}#2\par}}
\newcommand\Lac{\V{}{\ang{⟨}…\ang{⟩}}}
\newcommand\Segno[1]{\markboth{#1}{#1}}
\newcommand\titolo[1]{\par\needspace{6\baselineskip}\vskip1.1\baselineskip plus .5\baselineskip{\leftskip=9mm\raggedright\noindent\large #1\par}\nobreak\vskip.45\baselineskip}
\newcommand\TitoloIt[3]{\titolo{\hypertarget{it:#1}{}\label{it:#1}\markboth{#3}{#3}\pdfbookmark[1]{#3}{bm:#1}\hyperlink{g:#1}{\color{rubrica}\titoli\itshape #3}\enspace\hyperlink{la:#1}{\footnotesize\color{tenue}#2}}}
\newcommand\TitoloLa[2]{\titolo{\hypertarget{la:#1}{}\label{la:#1}\pdfbookmark[1]{#2}{bl:#1}\hyperlink{it:#1}{\color{rubrica}#2}}}

% Parti
\newcommand\Recto{\clearpage\ifodd\value{page}\else\thispagestyle{empty}\null\clearpage\fi}
\newcommand\Parte[4][\Recto]{#1\thispagestyle{plain}\markboth{}{}\gdef\testaD{#4}%
  \phantomsection\pdfbookmark[0]{#2}{pt:#3}\label{pt:#3}%
  \vspace*{.8\baselineskip}{\centering\epigrafe\fontsize{17}{21}\selectfont\color{rubrica}\MakeUppercase{#2}\par\vskip7pt\atomo{.22}\par}\vspace{.6\baselineskip}\@afterindentfalse\@afterheading}
\newcommand\TitoloGuida[3]{\par\needspace{5\baselineskip}\vskip1.5\baselineskip plus .5\baselineskip
  {\noindent\raggedright\hypertarget{g:#1}{}\label{g:#1}\markboth{#3}{#3}\pdfbookmark[1]{#3}{bg:#1}\large\hyperlink{it:#1}{\color{rubrica}\titoli\itshape #3}\enspace\hyperlink{la:#1}{\footnotesize\color{tenue}#2}\par}%
  \nobreak\vskip.45\baselineskip\@afterindentfalse\@afterheading}
\newcommand\colonne[3]{\makebox[2.6em][r]{#1}\makebox[2.9em][r]{#2}\makebox[2.9em][r]{#3}}
\newcommand\Somm[3]{{\noindent\hangindent=5.4em\hangafter=1\rightskip=9.4em plus 1fil\makebox[5.4em][l]{\color{tenue}#2}\hyperlink{it:#1}{#3}\nobreak\hfill
  \rlap{\hskip1em\colonne{\pageref{it:#1}}{\pageref{la:#1}}{\pageref{g:#1}}}\par}}
\newcommand\SommParte[2]{{\noindent\hyperref[pt:#2]{#1}\hfill\pageref{pt:#2}\par}}
\newcommand\Sigla[2]{{\noindent\makebox[3em][l]{\color{rubrica}#1}#2\par}\vskip4pt}
\newcommand\Voce[2]{{\noindent\hangindent=1.2em\hangafter=1 #1\quad{\color{tenue}#2}\par}}
\newcommand\SezioneBib[1]{\par\vskip\baselineskip{\noindent\color{rubrica}\titoli\itshape #1\par}\nobreak\vskip.4\baselineskip}
\newcommand\Bib[2]{{\noindent\hangindent=1.2em\hangafter=1\hypertarget{bib:#1}{}#2\par}\vskip2pt}
\makeatother

\begin{document}
% Copertina
\thispagestyle{empty}\pdfbookmark[0]{Copertina}{cop}
\begin{tikzpicture}[remember picture,overlay,x=1mm,y=1mm,shift={(current page.north west)}]
  \node[tenue] at (75,-27) {\maiuscoletto\fontsize{14}{16}\selectfont\addfontfeature{LetterSpace=5}Tito Lucrezio Caro};
  \node[rubrica] at (75,-40) {\epigrafe\fontsize{26.5}{30}\selectfont\addfontfeature{FakeBold=.8}LA NATURA DELLE COSE};
  \node[tenue] at (75,-51) {\titoli\itshape\fontsize{14}{16}\selectfont De rerum natura};
  \node[rubrica] at (75,-66) {\epigrafe\fontsize{13}{15}\selectfont\addfontfeature{LetterSpace=6}LIBRO ${ordinale.toUpperCase()}};
  \node at (75,-121) {\includegraphics[width=132mm]{../public/immagini/arapacis.png}};
  \node[tenue] at (75,-181) {\titoli\fontsize{11.5}{14}\selectfont Traduzione e Guida alla lettura di Antonio Vigilante};
\end{tikzpicture}
\clearpage\thispagestyle{empty}\null\clearpage

% Frontespizio
\thispagestyle{empty}\pdfbookmark[0]{Frontespizio}{front}
{\centering
\vspace*{16mm}{\maiuscoletto\fontsize{14}{17}\selectfont\color{tenue}Tito Lucrezio Caro\par}\vspace{9mm}
{\epigrafe\fontsize{22}{27}\selectfont\color{rubrica}LA NATURA DELLE COSE\par}\vspace{3mm}
{\titoli\itshape\large\color{tenue}De rerum natura\par}\vspace{10mm}
{\epigrafe\fontsize{12.5}{15}\selectfont LIBRO ${ordinale.toUpperCase()}\par}\vspace{12mm}
{\titoli\large Traduzione e Guida alla lettura\\[2pt]di Antonio Vigilante\par}
\vfill\atomo{.26}\par\vspace{7mm}{\titoli Zenodo ${ANNO}\par}\vspace*{4mm}}
\clearpage

% Colophon
\thispagestyle{empty}\vspace*{\fill}
{\small\noindent Licenza Creative Commons BY-SA 4.0\par\medskip
\noindent Zenodo\\DOI: ${DOI ? `\\href{https://doi.org/${DOI}}{${esc(DOI)}}` : '{\\color{tenue}[da aggiungere]}'}\\${RIVEDUTA ? `Prima versione: ${ANNO}. Revisione: ${RIVEDUTA}` : ANNO}\par\medskip
\noindent Testo latino: Cyril Bailey, Oxford 1947.\par\medskip
\noindent In copertina: \emph{Tellus Mater}, rilievo dell’Ara Pacis, Roma. Elaborazione grafica.\par}

\clearpage\thispagestyle{plain}\pdfbookmark[0]{Sommario}{somm}\gdef\testaD{Sommario}
{\centering\epigrafe\fontsize{17}{21}\selectfont\color{rubrica}SOMMARIO\par}\vspace{\baselineskip}
{\small{\noindent\hfill\color{tenue}\itshape\colonne{italiano}{latino}{guida}\par}\vskip3pt
${sommario}
\vskip.8\baselineskip
\SommParte{Sigle}{sigle}
\SommParte{Indice dei nomi e dei luoghi}{nomi}
\SommParte{Bibliografia}{bib}}

\Parte[\clearpage]{Sigle}{sigle}{Sigle}
{\small\noindent Codici manoscritti citati nelle note al testo latino.\par}\vskip\baselineskip
${sigle}

\Parte{Libro ${ordinale}}{it}{\rightmark}
\begin{Versi}
${italiano}
\end{Versi}
\Parte{Liber ${['primus', 'secundus', 'tertius', 'quartus', 'quintus', 'sextus'][libro - 1]}}{la}{\emph{De rerum natura} ${romano}, \rightmark--\leftmark}
\begin{Versi}\selectlanguage{latin}
${latino}
\end{Versi}\selectlanguage{italian}
\Parte{Guida alla lettura}{guida}{\rightmark}
${corpoGuida}
\Parte[\clearpage]{Indice dei nomi e dei luoghi}{nomi}{Indice dei nomi e dei luoghi}
{\small\noindent I numeri rimandano ai versi latini.\par}\vskip\baselineskip
\begin{multicols}{2}
${indiceNomi}
\end{multicols}
\Parte[\clearpage]{Bibliografia}{bib}{Bibliografia}
{\small\noindent Opere citate nella Guida alla lettura e nelle note.\par}
{\raggedright ${bib}}
\end{document}
`;

fs.mkdirSync('pdf', { recursive: true });
const uscita = `pdf/libro-${ordinale}.tex`;
fs.writeFileSync(uscita, tex);
console.log(`${uscita}: ${passi.length} passi, ${contaNote} note`);
if (!DOI) avvisi.push('DOI non ancora indicato: il colophon riporta "[da aggiungere]"');
for (const a of new Set(avvisi)) console.warn('Attenzione:', a);
