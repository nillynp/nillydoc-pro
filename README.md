# NillyDoc Pro — Ultra-Light Prepress & Pro PDF Studio

> **Πανάλαφρο (1 μόνο `.exe` ~805 KB!), Acrobat Pro+ PDF Object & Point Editor + Prepress Studio για Windows 10/11 & Κινητό (PWA).**
> **0 MB RAM στο παρασκήνιο** · **100% τοπική επεξεργασία (0 uploads, 0 τηλεμετρία)** · **Χωρίς Electron, χωρίς συνδρομές, χωρίς διαφημίσεις.**
>
> **created by [Nilly graphics (Sotiris Christos)](https://nillygraphics.com/)**

---

## Γιατί NillyDoc Pro v2.0.0;

| Λύση | Μέγεθος στον δίσκο | Background RAM | Prepress CMYK/RGB/DPI | Windows Default `.pdf` | 100% Τοπικό |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Adobe Acrobat Pro | ~2.500 MB | 200–500 MB | Ναι (Συνδρομή) | Ναι | Όχι (Cloud) |
| PDFgear | 377.6 MB | ~35 MB | Όχι | Ναι | Ναι |
| **NillyDoc Pro v2.0.0** | **~805 KB (1 EXE)** | **0 MB** | **Ναι (Offline Preflight)** | **Ναι (Native Zero-Admin)** | **Ναι (0 CDNs)** |

---

## Δυνατότητες NillyDoc Pro v2.0.0

- **Πραγματική Επεξεργασία Αντικειμένων & Σημείων PDF (Acrobat Pro+ Engine — Μηδέν Λευκά Πλαίσια!):**
  - **Διάφανη επεξεργασία κειμένου PDF (χωρίς λευκό κουτί από πίσω):** αφαιρεί το αρχικό κείμενο απευθείας από το PDF content stream, διατηρώντας 100% άθικτες ρίγες, σκούρα banners, gradients & φωτογραφίες από πίσω. Live stepper μεγέθους (`4–220 pt`), 8 λαβές αλλαγής μεγέθους & περιστροφή σε όλες τις λειτουργίες, και αποθήκευση ως πραγματικό selectable vector κείμενο (WinAnsi) + 4× print DPI Ελληνικά.
  - **Επεξεργασία Ενσωματωμένων Εικόνων PDF:** επιλογή, μετακίνηση, αλλαγή μεγέθους, περιστροφή, αναστροφή (`⇄ / ⇅`), αντικατάσταση ή διαγραφή εικόνων (ακόμα και κυκλικά clipped πορτρέτα!) σε 100% αρχικό DPI χωρίς να μένει λευκό κενό.
  - **Επεξεργασία Διανυσμάτων & Σημείων / Κόμβων (`Σημεία` / `D`):** άμεση επιλογή & μετακίνηση κόμβων και λαβών καμπυλών Bezier (`m/l/c/h`), προσθήκη κόμβου με κλικ σε γραμμή/καμπύλη, `Alt+Κλικ` διαγραφή κόμβου, αλλαγή χρώματος/πάχους και native αποθήκευση ως πραγματικά διανύσματα PDF.
  - **Δεξί κλικ Context Menu & Πλήρες Undo/Redo (`Ctrl+Z` / `Ctrl+Y`)** σε όλες τις αλλαγές κειμένων, εικόνων & διανυσμάτων.

- **Ήρεμη Προβολή + Επεξεργασία On-Demand (`E`) & Κατηγοριοποιημένα `Εργαλεία ▾`:**
  - Όταν ανοίγεις ένα PDF βλέπεις καθαρό το έγγραφο χωρίς χύμα μπάρες εργαλείων.
  - Με κλικ στο **Επεξεργασία (`E`)** ανοίγει η καθαρή μπάρα επεξεργασίας & διαστάσεων — και με **✓ Τέλος (`Esc`)** επιστρέφεις στην ήρεμη προβολή.
- **Prepress & Preflight Studio (`Shift+P` — Για Γραφίστες & Τυπογραφεία):**
  - **Πραγματικός Εντοπισμός RGB (Zero False Positives):** αναλύει απευθείας raw PDF content streams & Form XObjects, βρίσκει κάθε **RGB εικόνα, RGB διάνυσμα, RGB κείμενο & RGB gradient**, και τα επισημαίνει με φωτεινά πλαίσια πάνω στις σελίδες + κλικ για άμεση μετάβαση.
  - **Χρωματικά Προφίλ & Spot / Pantone Μελάνια:** διαβάζει `OutputIntents` & `ICCBased` προφίλ (`ISO Coated v2 (ECI)`, `FOGRA39`, `PDF/X-1a`, `PDF/X-4`) και εντοπίζει όλα τα **Spot / Pantone / CutContour / DieLine / White / Varnish** μελάνια.
  - **Πραγματικό Effective DPI για Όλες τις Εικόνες:** υπολογίζει το πραγματικό DPI στην τοποθετημένη διάσταση (`mm`), επισημαίνει εικόνες `< 300 DPI` / `< 150 DPI` και τις δείχνει πάνω στη σελίδα.
  - **Έλεγχος Προεκτύπωσης:** `TrimBox` / `BleedBox` / **Safe Zone 3 mm** οπτικοί οδηγοί + επεξεργαστής Boxes, έλεγχος ενσωματωμένων γραμματοσειρών (και CID/Type0 Ελληνικών), **White Overprint trap**, **Rich Black μικρό κείμενο (<12 pt)**, **Hairlines (<0.25 pt)**, **TAC > 300%**, Overprint & Live Transparency + **Πιπέτα CMYK / TAC% (`K`)** & εξαγωγή Report στο **NillyNote Pro**.
- **Ακριβείς Διαστάσεις Παντού (`mm` / `cm` / `pt` / `in`):**
  - Live διαστάσεις **Σελίδας (`Trim` + `Bleed`)**, **Συνόλου Εγγράφου** (μεικτά μεγέθη & συνολικό εμβαδόν `cm²`) και **Επιλεγμένου Αντικειμένου / Πολλαπλής Επιλογής** (`X`, `Y`, `W`, `H`, `°` με 8 λαβές αλλαγής μεγέθους, `<3 mm` Safe Zone warning, `Ctrl+D`, `Arrow` nudge 0.5 mm & **Χάρακα Μέτρησης `L`**).
- **Πλήρης Επεξεργασία PDF, Άμεση Περιστροφή (`↺ / ↻`) & Universal Export (9 Μορφές):**
  - Άμεση περιστροφή τρέχουσας σελίδας (`−90°` / `+90°`) από την κεντρική μπάρα & **Περιστροφή όλων των σελίδων `+90°`**, inline επεξεργασία υπαρχόντων κειμένων (με αυτόματο sample φόντου & μελανιού), νέο κείμενο (Sans/Serif/Mono, Bold, Italic, **100% K Black**, Custom CMYK/HEX), έξυπνη κάλυψη φόντου (Whiteout), εικόνες/λογότυπα, σχήματα, υπογραφές, σφραγίδες, σχόλια, υδατογράφημα, αρίθμηση σελίδων, Merge, Split, **Εικόνες → PDF (με Resize)**, συμπίεση PDF & **Export σε 9 μορφές (`PNG`, `JPG`, `WebP`, `TIFF 300/600 DPI Print`, `BMP`, `SVG mm`, `Word .rtf`, `TXT`, `Prepress HTML`)**.

---

## Εγκατάσταση στα Windows 10/11 (1 Μόνο `.exe` — Zero Admin)

1. Κατέβασε το **`NillyDoc-Pro-v2.0.0-Windows.zip`** από τα [GitHub Releases](https://github.com/nillynp/nillydoc-pro/releases) (περιέχει **μόνο 1 αρχείο: `NillyDocPro.exe`**).
2. Τρέξε το **`NillyDocPro.exe`**: εγγράφεται αυτόματα στα Windows για αρχεία `.pdf` (χωρίς Administrator) και φτιάχνει συντομεύσεις σε Desktop & Start Menu.
3. Για να ανοίγει κάθε `.pdf` με διπλό κλικ: Δεξί κλικ σε `.pdf` → **Άνοιγμα με** → **NillyDoc Pro** → **Πάντα**.
4. **Απεγκατάσταση:** Τρέξε `NillyDocPro.exe --uninstall`.

---

## Πιστώσεις & Άδεια

- **Δημιουργός:** **created by [Nilly graphics (Sotiris Christos)](https://nillygraphics.com/)**
- **Άδεια:** MIT License
- **Offline Open-Source PDF Engines:** `pdf.js` (Apache-2.0) & `pdf-lib` (MIT), ενσωματωμένα τοπικά.

## Third-party libraries

- PDF.js 3.11.174 — [Apache License 2.0](web/vendor/LICENSE-pdfjs.txt). JavaScript evaluation is disabled in the PDF loader.
- pdf-lib 1.17.1 — [MIT License](web/vendor/LICENSE-pdf-lib.md).
