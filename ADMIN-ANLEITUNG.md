# Admin-Bereich (admin.html) – Anleitung

Mit `admin.html` änderst du Portfolio und Leistungen im Browser, ohne VS Code.
Adresse online: **https://daniellucasworks.com/admin.html** (nicht auf der Seite verlinkt, für Suchmaschinen gesperrt).

## Schritt 1: Token erstellen (einmalig, ca. 3 Minuten)

Der Token ist dein Schlüssel. Er erlaubt dem Admin, **nur in deinem Repository „portfolio“** Dateien zu ändern.

1. Auf github.com einloggen. Oben rechts auf dein Profilbild → **Settings**.
2. Links ganz unten **Developer settings** → **Personal access tokens** → **Fine-grained tokens**.
3. **Generate new token**.
4. **Token name:** `Admin Webseite`. **Expiration:** z. B. 1 Jahr (danach einfach einen neuen erstellen).
5. **Resource owner:** daniellucasworks.
6. **Repository access:** *Only select repositories* → **portfolio** auswählen.
7. **Permissions** → *Repository permissions* → **Contents: Read and write**. Alles andere bleibt aus (Metadata: Read-only kommt von selbst).
8. **Generate token**. Den Token (beginnt mit `github_pat_`) **sofort kopieren**, GitHub zeigt ihn nur einmal.

## Schritt 2: Anmelden
1. `https://daniellucasworks.com/admin.html` öffnen.
2. Token einfügen → **Anmelden**.
3. Haken bei „angemeldet bleiben“ nur auf deinem eigenen Computer oder Handy. Ohne Haken musst du den Token nach dem Schliessen des Tabs neu einfügen.

## Sicherheit
- Teile den Token nie, poste ihn nirgends. Wer ihn hat, kann dein Repository ändern.
- Die Seite admin.html ist öffentlich erreichbar, aber ohne Token kann niemand etwas ändern.
- Token verloren oder verdächtig? Auf GitHub (Settings → Developer settings → Fine-grained tokens) löschen und einen neuen erstellen.
- Der Token wird nur an GitHub gesendet. Die Auto-Übersetzung schickt nur deine deutschen Texte an den Dienst MyMemory.

## Benutzen
**Portfolio:** *+ Neues Werk* → Kategorie wählen → Bild(er) hinzufügen (werden automatisch in WebP, max. 1600 px, umgewandelt und richtig benannt, z. B. `illustration-04.webp`) → Titel und Beschreibung auf Deutsch → *Aus Deutsch übersetzen* → EN/FR in den Tabs prüfen → Social-Links → *Übernehmen*.
- Mehrere Bilder = Serie/Fortschritt (erstes Bild = Titelbild im Raster).
- Mit ↑ ↓ änderst du die Reihenfolge, mit *Bearbeiten* änderst oder löschst du ein Werk. Neue Werke stehen standardmässig ganz vorne (= neueste zuerst).
- **Viele Werke:** Der Admin zeigt 12 Werke pro Seite (Knöpfe *Zurück / Weiter*). Oben suchst du nach Titel (in jeder Sprache) oder Nummer, filterst nach Kategorie und sortierst: *Neueste zuerst*, *Älteste zuerst* oder *Name A–Z*. ↑ ↓ gibt es nur bei „Neueste zuerst“ ohne Suche und Filter.
- **Überschrift des Portfolios:** steht oben im Portfolio-Tab (*Überschrift ändern*), nicht mehr im Tab „Seite“.
- **Kategorien verwalten:** Knopf *Kategorien verwalten*. Umbenennen (DE/FR/EN), neue Kategorien anlegen, Reihenfolge ändern (= Reihenfolge der Filterknöpfe), leere Kategorien löschen. Beim Umbenennen bleiben alle Werke dabei, nichts hängt mit altem Namen fest. Eine Kategorie mit Werken lässt sich erst löschen, wenn du die Werke verschoben hast. Die Kategorie eines Werks änderst du im Werk-Editor.
- Beschreibung: Leerzeile = neuer Absatz. Links im Text: `[Text](https://…)`.

**Leistungen:** *+ Neue Leistung* → Gruppe, Titel, Beschreibung, Preis (+ optional Zusatzzeile) → übersetzen → *Übernehmen*. Der Anfrage-Knopf öffnet das Kontaktformular mit dem Titel der Leistung.
- **Ansicht:** *Blöcke* (Kacheln) oder *Liste*, dazu Filter nach Gruppe.
- **Gruppen** (z. B. Branding, Illustration): *Gruppen verwalten*. Eigene Liste, unabhängig von den Portfolio-Kategorien. Unterpunkte wie „Visitenkarten“ oder „Flyer“ legst du als eigene Leistungen in der Gruppe „Branding“ an. Auf der Seite erscheinen Filterknöpfe; unter „Alle“ sind die Leistungen nach Gruppen geordnet.
- **Beispiele:** Im Leistungs-Editor wählst du bis zu 6 Werke aus deinem Portfolio. Auf der Seite erscheinen sie als kleine Bilder in der Karte; ein Klick öffnet das Werk gross. Löschst du ein Werk, verschwindet es automatisch aus den Beispielen.

**Seite (Texte und Bilder der Bereiche):** Im Tab *Seite* bearbeitest du Startbereich (Hero) mit Startbild, Einleitung der Leistungen, Manga (Text und bis zu 6 Bilder), Über mich (Text, Badges, Foto), Kontakt und den Google-Titel. Bilder werden wie beim Portfolio in WebP umgewandelt. Wenn du den deutschen Text änderst, setze bei der Übersetzung den Haken *überschreiben*, sonst bleiben alte EN/FR-Texte stehen.

**Veröffentlichen:** Unten erscheint die Leiste *Veröffentlichen*. Sie schreibt alle Änderungen auf einmal nach GitHub. Nach 1 bis 2 Minuten ist die Seite aktualisiert (Ctrl+F5). Bis dahin ist nichts online, du kannst also in Ruhe ändern oder *Verwerfen*.

## Wichtig
- Seit der Admin läuft, liegen Werke, Titel, Beschreibungen und Leistungen in **`data/content.js`**. Die Einträge `titles`, `descriptions`, `links` in `config.js` und die Leistungstexte in `translations.js` gelten dann nicht mehr für diese Werke.
- **Lade `data/content.js` und die Bilder in `images/portfolio/` nie mehr von Hand aus einem alten ZIP hoch.** Sonst überschreibst du Änderungen vom Admin. Neue Versionen von `index.html`, `css/`, `js/` kannst du weiter hochladen.
- Übersetzungen sind maschinell (nicht perfekt). Prüfe Eigennamen (Charaktere, Titel).
- Etwas ging schief? Auf GitHub unter *Commits* siehst du jede Änderung und kannst zurück.
- Notfall ohne Admin: `data/content.js` in VS Code bearbeiten (Format wie in der Datei, Kommas und Anführungszeichen beachten).

## Neu in v8: Anfragen, Kundenstimmen, Support me

**Leistungen → Bearbeiten**
- *Beispieltext im Anfrage-Formular*: erscheint grau im Nachrichtenfeld, wenn jemand bei dieser Leistung auf „Anfrage schicken“ klickt. Stell dort die Fragen, die du für ein Angebot brauchst. Leer = allgemeiner Text (Tab „Seite“ → Kontakt).
- *Im Formular Format wählen lassen*: zeigt die Knöpfe A4 / A3 / Anderes im Formular.
- *Beispiele aus dem Portfolio*: Werke auswählen, die als kleine Bilder auf der Karte erscheinen. Bitte pro Leistung 1 bis 3 auswählen.

**Formular (für alle)**
- Neue Felder: „Bis wann?“ (Datum) und „Link zu einem Referenzbild“. Bilder hochladen geht bei Formspree nur im bezahlten Tarif, deshalb ein Link-Feld.

**Tab „Stimmen & Support“**
- *Kundenstimmen*: Name, Sterne, Projekt, Text. Erscheint nur mit Häkchen „Der Kunde hat zugestimmt“ und „Auf der Seite zeigen“.
- *Datum, Quelle, Profilbild*: Datum der Bewertung (auf der Seite „vor 3 Tagen“, in den ersten 30 Tagen mit „Neu“), Quelle „Google“ zeigt „via Google“ mit Link zu deinem Profil, ohne Profilbild erscheint der Anfangsbuchstabe. Lange Texte werden gekürzt mit „Mehr lesen“.
- *Fotos zur Kundenstimme*: bis zu 3 Fotos (z. B. das Werk beim Kunden zu Hause). Besucher tippen darauf und sehen sie gross. Die Stimmen kommen nicht automatisch von Google: Du überträgst sie selbst (mit Erlaubnis des Kunden).
- *Google-Links*: Link zu allen Bewertungen und Kurzlink „Bewertung schreiben“. Leer = keine Knöpfe.
- Der Bereich „Kundenstimmen“ (und der Menüpunkt „Stimmen“) erscheint erst, wenn es eine Stimme oder einen Google-Link gibt.
- *Amazon-Wunschliste* und *Spenden-Link*: Ist eins davon gefüllt, erscheint der kleine Bereich „Unterstütze mich“ über dem Footer und ein Link im Footer.

**Manga**
- Die Manga-Bilder auf der Seite lassen sich jetzt antippen und gross ansehen (mit Pfeilen, Wischen und Zoom).

## Entwürfe: später weitermachen

**Automatisch (gleicher PC und Browser)**
- Der Admin merkt sich jede Änderung sofort, auch ein halb ausgefülltes Formular (noch ohne „Übernehmen“) und den offenen Tab. Oben steht „Entwurf gespeichert um …“.
- Öffnest du den Admin wieder, fragt er: „Du hast einen Entwurf“ → **Weitermachen** oder **Verwerfen**.
- Auch Bilder, die du in einem Formular hinzugefügt, aber noch nicht mit „Übernehmen“ bestätigt hast, merkt er sich.

**Auf jedem Gerät: „Entwurf speichern“**
- Unten neben „Veröffentlichen“ **und** in jedem offenen Formular (links unten). Speichert alles auf GitHub (Branch `admin-entwurf`), auch ein halb ausgefülltes Formular mit Bildern. Die Webseite ändert sich dabei **nicht**.
- Am anderen Gerät einfach den Admin öffnen und anmelden → „Weitermachen“.

**Handy:** Die Tabs und Konto-Links sind im Burger-Menü (☰ oben rechts). Neben „Admin“ steht der aktuelle Tab.

**Nach „Veröffentlichen“** wird der Entwurf auf diesem Gerät gelöscht. Den Entwurf auf GitHub löscht der Admin nach einer Rückfrage.

**Warnung „Die Webseite wurde geändert, nachdem dieser Entwurf gespeichert wurde“**: Dann hast du inzwischen an anderer Stelle veröffentlicht. Wenn du weitermachst und veröffentlichst, ersetzt der Entwurf diese neueren Änderungen. Im Zweifel lieber verwerfen.

## Herkunft der Werke und Wasserzeichen

**Werk bearbeiten → Herkunft**
- *Eigene Kreation*, *Fan-Art* oder *Kundenauftrag*: erscheint als Schild auf dem Bild und in der Grossansicht (mit kurzem Hinweis, z. B. dass Fan-Art nicht zu kaufen ist).
- *Erhältlich als* (nur bei eigenen Kreationen): Poster, Sticker, Tasse, Sketchbook, T-Shirt ankreuzen. Ein Produkt → Schild „Als Poster erhältlich“ und Knopf „Als Poster anfragen“; mehrere → „Auf Produkten erhältlich“ / „Als Produkt anfragen“, die Grossansicht nennt alle. Ist Poster dabei, zeigt das Formular A4/A3. **Erst ankreuzen, wenn du verkaufen darfst.**

**Tab Portfolio → Wasserzeichen**
- *Logo unten rechts*: dein vollständiges Logo (Zeichen + DANIEL LUCAS WORKS), automatisch weiss auf dunklen und schwarz auf hellen Stellen. *+ gross in der Mitte*: zusätzlich das Logo gross und sehr dezent in der Bildmitte (stärkerer Schutz). *Kein Wasserzeichen*. Die Logos liegen in images/watermark-white.svg und images/watermark-black.svg.
- **Pro Werk entscheiden:** Im Werk-Editor gibt es das Häkchen „Wasserzeichen auf die Bilder dieses Werks“ (für Fotos und Mockups ausschalten). Es wird beim „Übernehmen“ eingerechnet.
- **Bestehende Werke:** „Auf bestehende Werke anwenden …“ öffnet eine Liste mit **allen Fotos** jedes Werks, jedes mit eigenem Häkchen (angehakt = bekommt ein Wasserzeichen). Bilder, die schon eins haben, stehen grau mit „hat schon Wasserzeichen“ dabei. Die Auswahl merkt sich der Admin. Jedes Bild bekommt höchstens einmal eins.
- Das Wasserzeichen wird **fest ins Bild gerechnet**. **Entfernen:** In der Auswahlliste bei einem Foto mit „hat Wasserzeichen“ das Häkchen wegnehmen („Wasserzeichen entfernen“). Der Admin holt dann die Version von **vor** dem Wasserzeichen aus dem GitHub-Verlauf zurück. Das geht nicht, wenn das Bild mit Wasserzeichen hochgeladen wurde oder danach noch einmal ersetzt wurde: dann das Original mit ⟳ im Werk neu hochladen. **Originale darum immer auf dem PC behalten.**
- „Alle neuen anhaken/abwählen“ wirkt nur auf Fotos ohne Wasserzeichen. Entfernen geht nur einzeln.
- Online sind die Bilder höchstens 1600 px gross. Für ein scharfes A3-Poster braucht man etwa 3500 × 5000 px. Auch ohne Wasserzeichen wäre ein Druck davon also unscharf.
