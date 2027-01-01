# Galamanager – GaLaBau Software (Kern-MVP)

Webbasierte Branchenlösung für Garten- und Landschaftsbaubetriebe, angelehnt an **galawork**.
Dieses Repository enthält den abgestimmten **Kern-MVP**: Login & Rollen, Dashboard, Projekte/Baustellen,
Mitarbeiterverwaltung, Zeiterfassung mit Freigabe sowie Tages-/Wochen-Einsatzplanung.

Die Oberfläche ist durchgängig deutsch.

---

## Funktionen im Überblick

| Bereich | Beschreibung |
| --- | --- |
| **Login & Rollen** | Anmeldung per E-Mail/Passwort, JWT im `httpOnly`-Cookie, Rollen `admin`, `bauleiter`, `mitarbeiter`, Passwort ändern in der Sidebar |
| **Dashboard** | Drei rollenspezifische Ansichten (Administrator, Bauleiter, Mitarbeiter) mit eigenem Hero, Kennzahlen, Diagramm und Panels – siehe „Dashboard je Rolle“ |
| **Projekte / Baustellen** | Projektkarten mit Nummer, Status, Kunde, Adresse, Zeitraum, Soll-/Ist-Stunden und Fortschrittsbalken; Anlegen, Bearbeiten, Löschen (Admin/Bauleiter); das Feld **Kunde / Auftraggeber** wird aus dem Bereich **Adressen** (Kunden) gewählt, die Anschrift wird in die **Baustellenadresse** übernommen; Klick auf ein Projekt öffnet die Projektseite |
| **Projektdetails** (`/projekte/:id`) | Projektdetails oben (Kunde, Adresse, Zeitraum, Beschreibung, Soll-/Ist-Stunden, Fortschritt), **Wetter** für heute (Wetterlage, Temperatur, Niederschlag – automatisch vom Wetterdienst Open-Meteo für den Projektstandort), **Baustellen-Cockpit** (nur Admin/Bauleiter, einklappbar direkt unter dem Wetter: Kennzahlen zu Auftragssumme, Deckungsbeitrag/Ergebnis, Stunden Ist/Soll und Gewinn/Verlust (Planwert nach bzw. vor Fixkosten), Stundenfortschritt, Deckungsbeitrags-/Ergebnisrechnung aus der verknüpften Vorkalkulation inkl. Prognose bei Mehrstunden, Kosten nach Kostenart Plan vs. Ist, **Stunden-Soll/Ist je LV-Position** mit Status offen/im Plan/über Soll, Mitarbeiterstunden und PDF-Schaltflächen **Zeitvorgabeliste** und **Bedarfsliste**), **Zeitenliste** aller Zeiteinträge zu diesem Projekt (nur für Admin/Bauleiter sichtbar; Mitarbeiter sehen sie in den Projektdetails nicht), **Bautagebuch** (erfasste Tagesstunden den LV-Positionen bzw. selbst beschriebenen nicht vertraglichen Arbeiten zuordnen, optional als Rapportstunden kennzeichnen; **PDF-Exporte je Tag**: Rapport-PDF und Bautagebuch-PDF; **Eintragungen je Tag**: Behinderungen/Bedenken, Anordnungen durch den Auftraggeber, Bemerkungen; **Prüfung & Genehmigung** je Tag durch Bauleiter/Admin), **Materialliste** des Projekts (mit Art, **Verbucht am**, **Rapport**-Kennzeichnung und ggf. hinterlegtem Lieferschein; **„+ Material hinzufügen“** für alle Rollen – dasselbe Material kann mehrfach, z. B. an verschiedenen Tagen, verbucht werden), **Geräteliste** des Projekts (Geräte mit Art, **Verbucht am**, **Einsatzzeit** in Stunden z. B. 8 h, **Rapport**-Kennzeichnung, Notiz; **ohne Zeitwert**; **„+ Gerät hinzufügen“** für alle Rollen – Zuordnung aus der Firmen-Geräteliste oder automatisch über die Einsatzplanung, dasselbe Gerät auch mehrfach für verschiedene Tage), **Bestellungen / Preisvereinbarungen** (nur Admin/Bauleiter; aus den Angebotspreisen der Preisanfragen der verknüpften Vorkalkulation, mit Bestellnummer, PDF, Stornieren/Löschen; Grundlage für die Lieferscheinprüfung), **Bauakte** (fasst die Kategorien **Lieferscheine**, **Bilder**, **Aufmaße**, **Pläne und Dateien**, **Schriftverkehr** und **Dokumentation** zusammen; jede hochgeladene Datei wird einer Kategorie zugeordnet: Lieferscheine als Datei (PDF, Bild, Word, Excel, PowerPoint oder DWG) hochladen, fotografieren, aus Lagermaterial erstellen und als PDF herunterladen; in allen Kategorien (Lieferscheine, Bilder, Aufmaße, Pläne und Dateien, Schriftverkehr, Dokumentation) sind dieselben Dateitypen erlaubt: PDF, Bilder (JPG, PNG, WebP), Word, Excel, PowerPoint und DWG; alle Rollen können in allen Kategorien über **„+ Datei hinzufügen“** Dateien hinzufügen (Fotos auch per Kamera), bei den Dokument-Kategorien ist je Datei einstellbar, ob Mitarbeiter sie einsehen dürfen; siehe „Bauakte“), **Leistungsverzeichnis nach GAEB-Struktur** (Projekt-/Vergabekopf, Gliederungsebenen Los/Titel/Untertitel, OZ, Positionen mit Kurz-/Langtext, Menge/Einheit, **Stunden Soll/Ist** (Soll aus der Vorkalkulation, Ist aus dem Bautagebuch), EP/GB und Positionsart; pflegbar für Admin/Bauleiter; **GAEB-Import** aus DA XML, GAEB 90 und GAEB 2000 – Preise nur für Admin/Bauleiter sichtbar). **Alle Bereiche außer Wetter sind einklappbar** (Pfeil im Kartenkopf); beim Aufrufen der Projektseite sind sie eingeklappt. Der Bereich **Wetter** ist nicht einklappbar und immer vollständig sichtbar |
| **Kalkulation** (Navigation, nur Admin/Bauleiter) | Eigener Bereich mit den Reitern **Übersicht**, **Kalkulationen**, **Stammdaten** und **Arbeitsbereiche** (Administratoren sehen zusätzlich den Reiter **Jahresplanung**): **Übersicht** (Kennzahlen zu Auftragsbestand inkl. beauftragter Nachträge, offenen abgegebenen Angeboten, in Bearbeitung und nicht erhalten; Tabelle aller Vorkalkulationen/Angebote und Nachträge (mit Badge „Nachtrag“ und Nachtragsstatus) mit Nummer, Bezeichnung/Kunde, direkt änderbarem Status, Angebotssumme netto, letztem Angebotsdokument, verknüpftem Projekt/Auftragsdatum und beauftragten Nachträgen; Suche und Statusfilter). **Kalkulationen** (Vorkalkulationen mit **Leistungsverzeichnis** wie in den Projektdetails: Gliederung Los / Titel / Untertitel, **automatisch nummerierte OZ**, Kurz-/Langtext, Menge, Einheit, Positionsart; **GAEB-Import** (DA XML, GAEB 90, GAEB 2000) und **GAEB-Export** (DA XML X83 ohne / X84 mit Preisen). Jede LV-Position wird über **Teilleistungen/Kalkulationsbestandteile aus den Stammdaten** (Lohn, Gerät, Material, Sonstiges, Pflanze, Entsorgung, Fremdleistung – oder manuell) nach **Zuschlagskalkulation 1 oder 2** (BGK, AGK, WuG; gleich-/ungleichbelastend; Pflanzen EK-/VK-Rabatt; Deckungsbeitragsrechnung Soll-/Ziel-DB) kalkuliert; LV-Ansatz aus Arbeitsbereich + positionsweise abweichende Zuschläge; Summen je Kostenart und gesamt. Im Kalkulationsdialog sind die **6 Werte EKT, BGK, AGK, WuG, EP netto und GP netto einklappbar**, und man kann per Buttons oder **Pfeiltasten** zur vorherigen/nächsten LV-Position wechseln; **Ordnungszahlen automatisch nummeriert**, per **Drag & Drop verschiebbar** (Titel und Positionen), Button **„OZ neu nummerieren“**; **Stammdatenpositionen** mit Kurztext/Langtext und vorkalkulierten Bestandteilen lassen sich beim Anlegen einer neuen Position auswählen), **Stammdaten** (Kostenart-Teilleistungen + vorkalkulierte Stammdatenpositionen) und **Arbeitsbereiche** (Kalkulationsgrundlagen mit Verfahren, Sätzen, Pflanzen- und DB-Parametern). Die Kalkulationskarten in der Übersicht zeigen **Einzelkosten**, **W&G (Wagnis und Gewinn)** (`wug_total`), **Netto** und **Brutto**. Pro Vorkalkulation lassen sich **Kostenvoranschlag, Angebot und Auftragsbestätigung als PDF** ausgeben (mit stabilen Nummernkreisen `KV`/`AN`/`AB-JJJJ-NNNN`); der PDF-Export für Rechnungen ist entfernt. Zusätzlich stehen **EFB 221** und **EFB 223** als automatisch ausgefüllte PDFs auf Basis der **unveränderten amtlichen VHB-Formblätter (Stand 2023)** bereit (Buttons im Bereich Dokumente; ohne Firmenlogo). **„Als Auftrag übernehmen“** legt automatisch ein Projekt im Bereich Projekte an, hinterlegt das Angebot mit Gliederung und Positionen als Leistungsverzeichnis im Projekt und legt Kopien von Angebot, Auftragsbestätigung (sowie Kostenvoranschlag, falls vorhanden) als PDFs unter „Pläne und Dateien“ ab (für Mitarbeiter nicht sichtbar). Mitarbeiter sehen den Bereich nicht (kein Menüpunkt, Weiterleitung, API `403`) |
| **Texte & Zahlungsbedingungen** (Vorkalkulation/Nachtrag) | Im Dialog **„Bearbeiten“** einer Vorkalkulation bzw. eines Nachtrags: **Anschreiben (1. Seite)** (Brieftext auf der ersten Seite; leer = Standard-Einleitungstext der Dokumentart), **Vorbemerkungen** (vor dem LV), **Nachbemerkungen** (nach dem LV), **Hinweise** sowie **Zahlungsbedingungen** als Einstellung: **Sofort rein netto**, **Zahlbar in … Tagen rein netto**, **Skonto** (Prozent + Tage), **Nachlass** (Prozent + Tage) oder **Freitext**, jeweils mit optionalem Zusatz/Hinweis und Textvorschau. Die Texte und Zahlungsbedingungen werden in Kostenvoranschlag, Angebot und Auftragsbestätigung (PDF) ausgegeben – Anschreiben auf Seite 1, Vorbemerkungen vor der Positionstabelle, Nachbemerkungen/Hinweise/Zahlungsbedingungen nach der Tabelle; beim Kopieren einer Kalkulation bzw. eines Nachtrags werden sie übernommen. Gespeichert in `kalkulationen` (Spalten `anschreiben`, `vorbemerkungen`, `nachbemerkungen`, `payment_terms_*`). |
| **Material** (Hauptseite in der Navigation) | Zwei Reiter: **Material** (Materialpositionen je Projekt mit Bezeichnung, Menge, Einheit, **Art** – *Vom Lager*, *Zum Lager* z. B. zur Entsorgung oder *Lieferant* mit hinterlegtem Lieferschein – **Preis netto je Einheit** (nur Admin/Bauleiter sichtbar), **Verbucht am** (Datum der Erfassung), Notiz; Suche, Projekt- und Art-Filter) und **Lagermaterial** (Firmenlager: Bezeichnung, Bestand, Einheit, **Preis netto je Einheit** (nur Admin/Bauleiter sichtbar), Notiz). Material mit Art „Zum Lager“ wird dem Lagermaterial zugerechnet; erfassen, bearbeiten, löschen (Admin/Bauleiter); für Mitarbeiter schreibgeschützt und ohne Preise (weder Oberfläche noch API); in den Projektdetails können alle Rollen über „+ Material hinzufügen“ Material verbuchen (auch mehrfach) und in der Spalte „Lieferschein“ über „+ Lieferschein erstellen“ einen Lieferschein (auch für mehrere Materialien eines Tages) erstellen |
| **Adressen** (Navigation) | Adressverzeichnis mit Unterscheidung **Kunde** / **Lieferant** / **Mitarbeiter**: Firma/Name, Ansprechpartner, Straße, PLZ/Ort, **Telefon (geschäftlich), Telefon 2 (geschäftlich), Mobiltelefon, Fax (geschäftlich), E-Mail 1, E-Mail 2, Webseite/Homepage**, Notiz; Suche und Art-Filter; erfassen, bearbeiten, löschen (Admin/Bauleiter); für Mitarbeiter schreibgeschützt. Adressen der Art **Mitarbeiter** lassen sich im Bereich **Mitarbeiter** mit einer Person verknüpfen |
| **Geräte** (Navigation) | **Geräteliste des Betriebs** mit Unterscheidung **Gerät** (mit **Preis / Zeitwert** in €/h, optional) und **Kleingerät** (wird pauschal erfasst – ohne Preis/Zeitwert); Suche, Art-Filter; erfassen, bearbeiten, löschen (Admin/Bauleiter); für Mitarbeiter schreibgeschützt; in den Projektdetails können alle Rollen über „+ Gerät hinzufügen“ Geräte verbuchen (auch mehrfach). **Preis/Zeitwert (€/h) sehen nur Admin und Bauleiter** – Mitarbeiter bekommen ihn weder in der Oberfläche noch über die API (`hourly_rate: null`); in der Projekt-Geräteliste wird er niemandem angezeigt. Geräte mit Preis werden in den Kalkulations-Stammdaten (Kostenart Gerät) angeboten. Geräte erscheinen in der Geräteliste der Projekte und können in der Einsatzplanung zugeordnet werden. **Wartung & Prüfung:** je Gerät Seriennummer, nächste Prüfung (TÜV/UVV) und nächste Wartung mit optionalem Intervall in Monaten sowie Erinnerungsvorlauf in Tagen; Fristen-Status in der Geräteliste (überfällig / bald fällig / aktuell); Wartungs- und Prüfprotokoll je Gerät (Art, Datum, nächste Fälligkeit, Kosten, Notiz) mit automatischer Fortschreibung der nächsten Fälligkeit aus dem Intervall; Erinnerungskarte **„Geräte: Prüfung & Wartung“** auf dem Dashboard für Admin/Bauleiter |
| **Mitarbeiter** | Team-Karten mit Rolle, Kontakt, Wochenstunden und Ist-Stunden der Woche; Anlegen, Bearbeiten, Deaktivieren, Löschen (nur Admin); Felder **Eintritt** und **Austritt** (optional) für anteiliges Soll und Urlaub; **Lohn oder Gehalt** (nur für Administratoren sichtbar und bearbeitbar); **Adresse (Mitarbeiter)** (optional mit einer Adresse der Art „Mitarbeiter“ verknüpfbar, auf der Team-Karte als Link zu den Adressen sichtbar) |
| **Zeiterfassung** | **Aufbau:** oben die Werkzeugleiste (Woche/Monat/Jahr, Zeitraum, **Abwesenheiten** bzw. **Urlaubsantrag**, **Soll & Urlaub**, **Zeit erfassen**), danach **Zeiteinträge**, **Soll & Saldo** und **Urlaubsübersicht**. Die Erfassung läuft über den Button **„Zeit erfassen“** (bzw. Bearbeiten in der Liste); das heute zugeteilte Projekt ist im Formular vorausgewählt. Wochen-, Monats- und Jahresansicht mit Summen (erfasst / genehmigt / offen / abgelehnt), Filtern, Erfassen mit Von/Bis/Pause oder direkter Stundeneingabe, Prüfung auf zeitliche Überschneidungen, Soll-/Ist-Vergleich mit Über- und Minusstunden (Feiertage mindern das Soll, Urlaub und Krankheit werden auf die erfassten Stunden angerechnet), Urlaubsübersicht (genommen / verblieben), Genehmigen/Ablehnen mit Begründung (Admin/Bauleiter) |
| **Einsatzplanung** | Wochenraster (Mo–So) mit **mehreren Projekten pro Mitarbeiter und Tag** („Weiterer Einsatz“), farbige Projektkarten, Klick auf freie Zelle zum Planen, Klick auf Einsatz zum Bearbeiten/Entfernen; **Gerätezuordnung** zu einzelnen Einsätzen und **Kolonnen** aus mehreren Mitarbeitern und Geräten; Geräte und Kolonnen-Namen erscheinen auf den Karten; für Mitarbeiter schreibgeschützt |

| **Lexware Office** (Navigation, nur Admin/Bauleiter) | Verbindung zur Lexware-Office-Public-API (API-Schlüssel, Verbindungstest), Kontaktesynchronisation Kunden/Lieferanten und Übersicht der LV-Übergaben. **Rechnungen werden nicht in Galamanager geführt:** Kostenvoranschlag, Angebot und Auftragsbestätigung entstehen in der Vorkalkulation; im Leistungsverzeichnis eines Projekts lässt sich das LV als **Rechnungsentwurf an Lexware Office** übergeben (Nummerierung, Finalisierung, E-Rechnung und GoBD-Ablage in Lexware Office). Der frühere Bereich „Buchhaltung“ mit Posteingang und Rechnungen ist entfernt. Mitarbeiter haben keinen Zugriff (kein Menüpunkt, API `403`) |
| **Mengennachweis** (Projektseite, nur Admin/Bauleiter; nach der Bauakte) | Bereich **Mengennachweis**: beliebig viele Mengennachweise je Projekt (erster automatisch aktiv; **Als aktiv setzen**, **Kopieren**, Status Entwurf/Geprüft, Bearbeiten, Löschen). **Mengenzeilen** je LV-Position mit Formeln: Länge, Rechteck/Fläche, Dreieck, Trapez, Kreis/Rundfläche, Quader/Volumen, Zylinder/Rundvolumen, Stückzahl, Freie Formel (Rechenausdruck mit + − × ÷ und Klammern, auch negative Abzüge) und Freie Menge; Ergebnis wird automatisch berechnet; optional **Hilfswert (H)** (zählt nicht zur Positionsmenge) oder **Kommentarzeile**; Zeilen kopierbar. **Mengen-Soll/Ist-Vergleich** je LV-Position: Auftragsmenge (LV), Mengennachweis-Menge, Abweichung (absolut und %), EP, Sollbetrag, Istbetrag und +/- Betrag; Abweichungen über ±10 % werden rot markiert. Mengen können wahlweise aus dem aktiven Mengennachweis, einem einzelnen oder allen Mengennachweisen verglichen werden. Änderungen werden im LV-Verlauf protokolliert. **Sortierung:** Mengenzeilen und LV-Positionen werden automatisch nach **Ordnungszahl (OZ)** sortiert (Zeilen ohne LV-Position stehen am Ende). **PDF-Ausgabe nach REB 23.003:** Der Button **PDF** an jedem Mengennachweis erzeugt ein PDF nach **REB 23.003** mit **Deckblatt** (Projekt-/Dokumentdaten, **verwendete Formeln** mit REB-Ansatz, Einheit und Zeilenanzahl sowie Übersicht) und anschließendem **Mengenverzeichnis** (je Position OZ, Kurz-/Langtext, LV-Menge, Mengenzeilen mit NR, REB-Rechenansatz, Menge und Einheit, Summe und Abweichung zur LV-Menge). Bei jeder Ausgabe wird automatisch eine Kopie in der **Bauakte** unter **Aufmaße** abgelegt (nicht für Mitarbeiter sichtbar). Gespeichert in `lv_aufmasse` und `lv_aufmass_positionen` (API `/api/aufmass…`). |
| **Nachträge** (Projektseite, nur Admin/Bauleiter; nach dem Leistungsverzeichnis) | Nachträge werden im Bereich **Kalkulation** über **„Neuer Nachtrag“** angelegt und mit demselben Aufbau wie eine Vorkalkulation kalkuliert (Projektzuordnung, eigene Nummer `N-JJJJ-NNN`, Leistungsverzeichnis mit Titeln/Positionen, Bestandteile, Zuschlagskalkulation, Dokumente, Kopieren, Verlauf). Status eines Nachtrags: **Entwurf → Eingereicht → Beauftragt / Abgelehnt** (mit Auftragsdatum). In der Kalkulation → **Übersicht** erscheinen Nachträge mit Badge „Nachtrag“ in der Tabelle. PDF-Dokumente von Nachträgen tragen den Vorsatz **Nachtrags…** (Nachtragsangebot, Nachtragsauftragsbestätigung, Nachtragskostenvoranschlag) in Titel, Dateiname und Bauakte. In der Nachtragsansicht (Kalkulation → Nachtrag öffnen) steht oben rechts wie bei einer Vorkalkulation der Button **„Als Auftrag übernehmen“** bereit: Er setzt den Status auf **Beauftragt** (mit Auftragsdatum), übernimmt das Nachtrags-LV automatisch ins verknüpfte Projekt und gibt die Positionen im Bautagebuch zur Zeiterfassung frei (`POST /api/kalkulation/:id/auftrag`). Sobald ein Nachtrag den Status **Beauftragt** hat, erscheint er in den Projektdetails im Bereich **Nachträge** (nach dem Leistungsverzeichnis) mit Nummer, Bezeichnung, Begründung, Netto/Brutto, Auftragsdatum und Link zur Kalkulation. Sein Leistungsverzeichnis wird dabei automatisch als Kopie ins Projekt-Leistungsverzeichnis übernommen und im Bereich Nachträge **im gleichen Aufbau wie das normale Leistungsverzeichnis** dargestellt (Gliederung, POS., Kurz-/Langtext, Menge/Einheit, Stunden Soll/Ist, Art, Einheits-/Gesamtpreis). Die beauftragten Positionen stehen im **Bautagebuch** zur Zeiterfassung zur Verfügung (Buchung auf die Nachtragsposition, Ist-Stunden erscheinen in der Spalte Stunden Soll/Ist und im Baustellen-Cockpit); im Haupt-Leistungsverzeichnis werden die Nachtragstitel nicht zusätzlich angezeigt. Das übernommene Nachtrags-LV ist in den Projektdetails **bearbeitbar** (Titel/Untertitel und Positionen anlegen, ändern und löschen wie im Haupt-Leistungsverzeichnis; neue Einträge erben die Nachtrags-Herkunft, Verschieben zwischen Haupt-LV und Nachträgen wird abgelehnt); Netto/Brutto/Stunden in den Projektdetails werden aus der bearbeiteten Projekt-Kopie berechnet. Haupt-LV und Nachträge nutzen dieselbe LV-Darstellung mit identischen Spaltenbreiten. Wird der Status zurückgenommen oder der Nachtrag gelöscht, wird die Kopie aus dem Projekt-LV entfernt. Beauftragte Nachträge zählen im Bereich Kalkulation → Übersicht zum Auftragsbestand. Bisher manuell gepflegte Nachträge werden automatisch in kalkulierte Nachträge übernommen. |
| **LV-Komfort & Änderungshistorie** (Projekt-LV und Vorkalkulation, nur Admin/Bauleiter) | **LV kopieren / übernehmen:** ganzes LV oder ausgewählte Titel/Positionen aus einem anderen Projekt-LV übernehmen (anhängen oder bestehendes LV ersetzen). In der Vorkalkulation: **Kalkulation kopieren** (Kopf, Ansatz, Titel, Positionen, Bestandteile als neue Vorkalkulation mit nächster Nummer) sowie **Positionen aus anderem LV übernehmen** (andere Vorkalkulation oder Projekt-LV, ganz oder als Auswahl). **Änderungshistorie/Verlauf** für Projekt-LV und Vorkalkulation: protokolliert Anlegen, Ändern (mit Feld-Diffs), Löschen, Statuswechsel, GAEB-Import, Kopieren und Auftragsübernahme inkl. Nutzer und Zeitpunkt (Tabelle `aenderungshistorie`, Verlaufs-Button mit Modal) |
| **PWA & mobile Schnellnavigation** | Installierbare **Progressive Web App** (Manifest, Service Worker, Icons, Theme-Farbe; Start-URL `/`). Kein eigener Menüpunkt/keine Seite „Mobil“ mehr. Auf kleinen Displays erscheint eine feste **untere Leiste** mit **Dashboard**, **Projekte**, **Bautagebuch**, **Fotos** und **Zeiten** (`/zeiterfassung`). **Projekte** öffnet automatisch das heute zugeteilte Projekt aus der Einsatzplanung (sonst die Projektliste). **Bautagebuch** und **Fotos** sind reine Verknüpfungen in die Projektdetails des zugeteilten Projekts (`?section=bautagebuch` öffnet den Bautagebuch-Bereich, `?section=fotos` öffnet die Bauakte mit Kategorie „Bilder“); eigene Seiten `/bautagebuch` bzw. `/fotos` gibt es nicht mehr. Das Bautagebuch in den Projektdetails nutzt die mobile Eingabemaske (drei Textfelder für Behinderungen/Bedenken, Anordnungen und Bemerkungen direkt im Tag). In der **Zeiterfassung** ist das zugeteilte Projekt beim Erfassen über „Zeit erfassen“ vorausgewählt |

### Rollen & Rechte

| Aktion | Admin | Bauleiter | Mitarbeiter |
| --- | :---: | :---: | :---: |
| Dashboard | ✔ | ✔ | ✔ (eigene Zahlen) |
| Projekte ansehen | ✔ | ✔ | ✔ |
| Projekte anlegen / bearbeiten / löschen | ✔ | ✔ | – |
| Projektdetails ansehen | ✔ | ✔ | ✔ |
| Zeitenliste in den Projektdetails (Projektzeiten aller Mitarbeiter) | ✔ (alle Zeiten) | ✔ (alle Zeiten) | – (Bereich ausgeblendet, API `403`) |
| Bautagebuch: erfasste Stunden LV-Positionen / Vertragsarbeiten (auch ohne LV mit Tätigkeitsbeschreibung) / nicht vertraglichen Arbeiten zuordnen, Rapportstunden kennzeichnen | ✔ | ✔ | ✔ |
| Bautagebuch-Zuordnungen aller Mitarbeiter bearbeiten / löschen | ✔ | ✔ | ✔ |
| Bautagebuch-Eintragungen je Tag (Behinderungen/Bedenken, Anordnungen durch den Auftraggeber, Bemerkungen) | ✔ | ✔ | ✔ |
| Bautagebuch-Tage prüfen / genehmigen / ablehnen / Genehmigung zurücknehmen | ✔ | ✔ | – (nur Status sehen) |
| Rapport-Kennzeichnung für Material / Geräte (Spalte „Rapport“ in den Projektdetails) | ✔ | ✔ | ✔ |
| Rapportarbeiten als PDF exportieren (ein Tagesrapport je Tag) | ✔ | ✔ | ✔ |
| Bautagebuch als PDF exportieren (Tagesblatt: Wetter, Mitarbeiter mit Zeiten und Arbeiten, Material, Geräte) | ✔ | ✔ | ✔ |
| Material verwalten (Seite „Material“, inkl. Lagermaterial mit Mindest-/Höchstbestand) | ✔ | ✔ | – |
| Adressen verwalten (Kunden, Lieferanten & Mitarbeiter) | ✔ | ✔ | – (nur lesen) |
| Geräte verwalten (Geräteliste des Betriebs) | ✔ | ✔ | – (nur lesen) |
| Material im Projekt verbuchen („+ Material hinzufügen“ in der Materialliste; auch dasselbe Material mehrfach) | ✔ | ✔ | ✔ (ohne Preise) |
| Material in der Projekt-Materialliste bearbeiten / löschen | ✔ | ✔ | ✔ (ohne Preise; vorhandener Preis bleibt erhalten) |
| Gerät im Projekt verbuchen („+ Gerät hinzufügen“ in der Geräteliste, inkl. Verbucht am & Einsatzzeit; auch dasselbe Gerät mehrfach) | ✔ | ✔ | ✔ (ohne Zeitwert) |
| Gerätebuchungen im Projekt bearbeiten / entfernen | ✔ | ✔ | ✔ (ohne Zeitwert) |
| Zeitwert (€/h) der Geräte sehen (Seite „Geräte“, Einsatzplanung, Projekt-Geräteliste) | ✔ | ✔ | – |
| Preise direkt in der Zeile bearbeiten (Materialliste und Geräteliste der Projektdetails) | ✔ | ✔ | – (API `403`) |
| Geräte in der Einsatzplanung zuordnen | ✔ | ✔ | – |
| Kolonnen planen / ändern / entfernen | ✔ | ✔ | – |
| Leistungsverzeichnis pflegen (Kopfdaten, Gliederung Los/Titel/Untertitel, Positionen) | ✔ | ✔ | – |
| LV-Preise sehen (Einheits-/Gesamtpreis, Summen) | ✔ | ✔ | – (weder Oberfläche noch API) |
| Stunden im Projekt-LV sehen (Soll aus der Vorkalkulation, Ist aus dem Bautagebuch, je Position und Summe) | ✔ | ✔ | ✔ (ohne Preise) |
| Baustellen-Cockpit: Stunden-Soll/Ist-Auswertung, kalkulierte vs. erfasste Kosten, Deckungsbeitrag/Ergebnis | ✔ | ✔ | – (keine Oberfläche, API `403`) |
| Zeitvorgabeliste und Bedarfsliste als PDF herunterladen | ✔ | ✔ | – (API `403`) |
| Lohn / Gehalt der Mitarbeiter sehen und eintragen (Mitarbeiter-Seite) | ✔ | – (weder Oberfläche noch API) | – (weder Oberfläche noch API) |
| Jahresplanung in der Kalkulation (Plankostenrechnung, 12-Monats-Planung) | ✔ | – (kein Reiter, API `403`) | – (kein Reiter, API `403`) |
| Lieferscheine hochladen / ansehen | ✔ | ✔ | ✔ |
| Lieferschein aus Lagermaterial erstellen (PDF) | ✔ | ✔ | ✔ |
| Lieferscheine löschen | ✔ (alle) | ✔ (alle) | ✔ (nur eigene) |
| Lieferschein einer Bestellung zuordnen / Wareneingang prüfen (Menge/Preis, geprüft/beanstandet) | ✔ | ✔ | – (API `403`; Status sichtbar) |
| Bestellungen / Preisvereinbarungen (Projektdetails) anlegen, stornieren, löschen, PDF | ✔ | ✔ | – (API `403`) |
| Bilder & Aufmaße hochladen / ansehen (Bilder fotografieren, Aufmaße auch als PDF) | ✔ | ✔ | ✔ |
| Bilder & Aufmaße löschen | ✔ (alle) | ✔ (alle) | ✔ (nur eigene) |
| Bauakte: Kategorien Lieferscheine, Bilder, Aufmaße, Pläne und Dateien, Schriftverkehr, Dokumentation (Zuordnung beim Hochladen, „+ Datei hinzufügen“) | ✔ | ✔ | ✔ (alle Kategorien; Dateien hochladen und ansehen) |
| Pläne und Dateien, Schriftverkehr, Dokumentation ansehen | ✔ (alle) | ✔ (alle) | ✔ (nur freigegebene; eigene Uploads sind sichtbar) |
| Freigabe für Mitarbeiter festlegen (Dokumente aus-/einblenden) | ✔ | ✔ | – (API `403`) |
| Dateien in der Bauakte löschen | ✔ (alle) | ✔ (alle) | ✔ (nur eigene) |
| Kalkulation (Vorkalkulation, Stammdaten, PDF-Dokumente) sehen / bearbeiten | ✔ | ✔ | – (kein Menüpunkt, Seite nicht erreichbar, API `403`) |
| Vorkalkulation als Auftrag übernehmen (Projekt + Angebot im LV anlegen) | ✔ | ✔ | – |
| Einsatzplanung ansehen | ✔ (alle) | ✔ (alle) | ✔ (nur eigene) |
| Einsätze planen / ändern / löschen | ✔ | ✔ | – |
| Zeiteinträge ansehen | ✔ (alle) | ✔ (alle) | ✔ (nur eigene) |
| Eigene Zeiteinträge erfassen / bearbeiten / löschen | ✔ | ✔ | ✔ |
| Zeiteinträge genehmigen / ablehnen | ✔ | ✔ | – |
| Sollarbeitszeit und Urlaubstage festlegen | ✔ | ✔ | – |
| Urlaubsantrag stellen / eigenen offenen Antrag zurückziehen | – (erfasst direkt) | – (erfasst direkt) | ✔ (nur eigene, Status „beantragt“) |
| Urlaubsanträge genehmigen / ablehnen | ✔ | ✔ | – (API `403`) |
| Feiertage und Abwesenheiten (Urlaub/Krankheit) direkt erfassen/löschen | ✔ | ✔ | – |
| Abwesenheiten in der Einsatzplanung sehen / Konfliktmarkierungen | ✔ | ✔ | ✔ (nur eigene Einsätze/Abwesenheiten) |
| Lexware Office: Ansicht, LV-Übergabe als Rechnungsentwurf & Übergabeübersicht | ✔ | ✔ | – (kein Menüpunkt, API `403`) |
| Lexware-Einstellungen, Verbindungstest & Kontaktesynchronisation | ✔ | – (Ansicht/Status lesbar, API `403` für Änderungen) | – |
| Mobil & PWA: eigene Zeiterfassung, Bautagebuch-Eintragungen, Baustellenfotos in der Bauakte | ✔ | ✔ | ✔ |
| Mitarbeiter verwalten | ✔ | – | – |

**Dashboard je Rolle**

- **Administrator** (Unternehmensübersicht, gold/smaragdgrüner Hero mit Schnellzugriffen Projekte, Kalkulation, Zeiterfassung):
  - Kennzahlen: **Aktive Baustellen**, **Offene Freigaben** (Anzahl + Stunden), **Team** (aktive Mitarbeiter), **Stunden diese Woche** (Team, mit Monatssumme).
  - **Angebote & Aufträge:** Statusübersicht aller Vorkalkulationen (Entwurf, Eingereicht, Beauftragt, Abgelehnt) mit Anzahl und Link zur Kalkulation.
  - **Offene Freigaben:** Liste der zu prüfenden Zeiteinträge (Mitarbeiter, Projekt, Stunden, Datum) mit Link zur Freigabe.
  - **Wochenstunden** (alle Mitarbeiter, Mo–So), **Heute im Einsatz**, **Baustellenfortschritt** (erfasste/geplante Stunden) und **Letzte Zeiteinträge** (alle Mitarbeiter).
- **Bauleiter** (Baustellen & Einsätze, petrolfarbener Hero mit Zeit erfassen, Einsatzplanung, Projekte):
  - Kennzahlen: **Heute im Einsatz** (geplante Mitarbeiter/Einsätze), **Offene Freigaben**, **Aktive Baustellen**, **Stunden diese Woche** (Team).
  - **Offene Freigaben** und **Heute im Einsatz** direkt oben; **Meine Einsätze** (eigene Planung der Woche); **Baustellenfortschritt** und **Letzte Zeiteinträge**.
- **Mitarbeiter** (persönliche Wochenansicht, grüner Hero mit Zeit erfassen und Einsatzplanung – ausschließlich eigene Daten):
  - Kennzahlen: **Stunden diese Woche** (mit Soll aus den Wochenstunden), **Stunden diesen Monat**, **Offene Einträge** (warten auf Freigabe), **Geplante Einsätze** (Tage in dieser Woche).
  - **Meine Wochenstunden** (eigenes Diagramm), **Meine Einsätze** (eigene Planung der Woche) und **Meine letzten Zeiteinträge**.
  - Keine Team-/Freigabe-/Projektfortschritts-/Angebotsdaten; die API liefert für Mitarbeiter nur die eigenen Daten.

**Freigabe-Logik der Zeiterfassung**

- Einträge, die Admin oder Bauleiter für sich selbst erfassen, sind automatisch `genehmigt`.
- Einträge für andere Mitarbeiter werden als `eingereicht` („Offen“) gespeichert und warten auf Freigabe.
- Sobald ein Mitarbeiter einen genehmigten oder abgelehnten Eintrag bearbeitet, springt er zurück auf `eingereicht`.
- Die Dauer wird aus `Von`/`Bis`/`Pause` berechnet; lässt man die Zeiten leer, kann man die Stunden direkt eingeben.
- **Überschneidungsprüfung:** Pro Mitarbeiter und Tag dürfen sich Zeitspannen nicht überlappen. Das Formular warnt
  bereits beim Eintippen und deaktiviert „Speichern“; auch das Backend lehnt überlappende Einträge mit `409` ab
  (z. B. bei direkten API-Aufrufen oder abweichendem Datum). Angrenzende Einträge (07:00–12:00 und 12:00–16:00) sind
  erlaubt, Einträge ohne `Von`/`Bis` sowie abgelehnte Einträge zählen nicht als Belegung.

**Ansichten & Sollarbeitszeit**

- **Seitenaufbau:** Oben steht die Werkzeugleiste (Woche/Monat/Jahr, Zeitraumwahl, **Abwesenheiten** bzw.
  **Urlaubsantrag**, **Soll & Urlaub**, **Zeit erfassen**), danach folgen **Zeiteinträge**, **Soll & Saldo** und
  **Urlaubsübersicht**. Die Erfassung läuft über den Button **„Zeit erfassen“**; das Formular wählt das heute
  zugeteilte Projekt vor, sofern vorhanden. Eine separate Schnellerfassungs-Maske oberhalb der Werkzeugleiste gibt
  es nicht mehr (der übrige Zeiterfassungsbereich bleibt unverändert).
- Die Zeiterfassung hat drei Ansichten: **Woche**, **Monat** und **Jahr** (umschaltbar oben links, Navigation mit
  Pfeilen und „Heute“). Die Jahresansicht zeigt zusätzlich eine Monatsaufstellung für einen wählbaren Mitarbeiter.
- Die **Sollarbeitszeit** (Wochenstunden, z. B. 40 Std.) und die **vertraglich vereinbarten Urlaubstage pro Jahr**
  (z. B. 30) werden direkt in der Zeiterfassung über die Schaltfläche „Soll & Urlaub“ gepflegt – Admin und Bauleiter
  können beides für alle aktiven Mitarbeiter setzen (Wochenstunden auch im Mitarbeiter-Formular der Verwaltung).
  Neue Mitarbeiter starten mit 40 Std./Woche und 30 Urlaubstagen.
- **Soll** = Arbeitstage (Mo–Fr) im Zeitraum bis heute **ohne Feiertage**, nur innerhalb der Beschäftigung laut
  **Eintritt/Austritt**, × Wochenstunden ÷ 5.
  Für zukünftige Zeiträume ist das Soll 0. **Erfasst** = alle Einträge ohne abgelehnte **plus Gutschrift für
  Urlaub und Krankheit** (siehe unten), **Saldo** = Erfasst − Soll (positiv = Überstunden, negativ = Minusstunden).
  Das Soll bezieht sich immer auf die aktuell hinterlegten Wochenstunden (keine Historisierung). Feiertage gelten für
  alle und werden in der Soll-Spalte als Zusatz (z. B. „1 Feiertag“) ausgewiesen. Wer laut Eintritt/Austritt im
  Zeitraum nicht beschäftigt ist und keine Daten hat, wird nicht aufgeführt; in der Namen-Spalte stehen die Daten
  als Hinweis (z. B. „Eintritt 01.07.2026 · Austritt 23.12.2026“).

**Feiertage, Urlaub & Krankheit**

- **Urlaubsanträge (Mitarbeiter):** In der Zeiterfassung sehen Mitarbeiter die Schaltfläche **„Urlaubsantrag“** (mit
  Anzahl offener Anträge). Der Dialog zeigt **Resturlaub, Anspruch und genehmigte genommene Tage** und erfasst einen
  Antrag mit Von/Bis und Notiz (ein Feld „Bis“ ist optional; ohne Bis-Datum gilt der Antrag für einen Tag).
  Mitarbeiter können nur `type='urlaub'` für sich selbst beantragen (Krankmeldungen erfasst die Bauleitung); der
  Antrag startet mit Status **Beantragt** (`POST /absences`). Offene eigene Anträge lassen sich im Dialog
  **zurückziehen** (`DELETE /absences/:id`, nur eigene & beantragt; sonst `403`/`409`). Die Liste „Meine Anträge &
  Abwesenheiten“ zeigt offene Anträge sowie Abwesenheiten des laufenden und nächsten Jahres mit Status-Badge.
  **Nur genehmigte Abwesenheiten** zählen für Urlaubsübersicht, Soll-Gutschrift und Planung.
- Über die Schaltfläche **„Abwesenheiten“** (nur Admin/Bauleiter) öffnet sich ein Dialog für das Jahr der aktuellen
  Ansicht:
  - **Offene Urlaubsanträge:** Alle Anträge mit Status `beantragt` werden oben aufgelistet (Mitarbeiter, Zeitraum,
    Notiz). **Genehmigen** oder **Ablehnen** mit optionaler Begründung (bei Ablehnung Pflicht)
    (`POST /absences/:id/decision` mit `{ decision: 'genehmigt' | 'abgelehnt', decision_note? }`; bereits entschiedene
    Anträge → `409`). Auf der Zeiterfassungsseite weist ein Hinweis („x offene Urlaubsanträge“) und die Schaltfläche
    „Abwesenheiten (x offen)“ auf offene Anträge hin.
  - **Urlaub & Krankheit:** Mitarbeiter, Art (`urlaub`/`krank`), Von, Bis und optionale Notiz; direkt erfasste
    Einträge sind sofort **genehmigt**. Zeiträume desselben Mitarbeiters dürfen sich mit bestehenden, nicht abgelehnten
    Einträgen/Anträgen nicht überschneiden (`409`). Tage werden als Werktage (Mo–Fr) bis heute gezählt; Wochenenden
    und Feiertage innerhalb eines Zeitraums zählen nicht.
  - **Feiertage:** Datum + Bezeichnung, einmalig pro Datum (`409` bei Dopplung); gelten für alle Mitarbeiter.
- **Gutschrift:** Für jeden genehmigten Urlaubs- bzw. Krankheitstag (Mo–Fr, kein Feiertag, bis heute) werden die
  Soll-Stunden des Tages (Wochenstunden ÷ 5, bei 40 Std. also 8 Std.) auf die **erfassten Stunden** angerechnet; im Feld „Erfasst“ erscheint dann z. B.
  „inkl. 16 h Urlaub/Krank“, in der Karte „Erfasste Stunden“ „inkl. 16 Std. Urlaub/Krank“. Das Soll bleibt dabei
  unverändert; der Saldo bleibt in Summe gleich (Gutschrift statt Soll-Minderung). Erfasste Arbeitszeit an einem
  Abwesenheitstag wird zusätzlich gezählt; zukünftige Tage werden noch nicht gutgeschrieben.
- Die Einträge lassen sich in der Liste mit dem Papierkorb wieder löschen (Admin/Bauleiter alle; Mitarbeiter nur
  eigene offene Anträge über den Urlaubsantrag-Dialog). Mitarbeiter sehen die Feiertage, aber nur ihre eigenen
  Abwesenheiten/Anträge (die Seite lädt sie automatisch mit).
- Ein Tag wird nur einmal berücksichtigt: Hat ein Feiertag Vorrang vor Urlaub/Krankheit, zählt er als Feiertag.
- Bei einer frisch aufgesetzten Datenbank werden für das Vorjahr, das aktuelle und das Folgejahr die bundesweiten
  Feiertage (Neujahr, Tag der Arbeit, Tag der Deutschen Einheit, 1./2. Weihnachtstag) angelegt; weitere (z. B.
  regionale) Feiertage können im Dialog ergänzt werden.

**Urlaubsübersicht**

- Die Karte **„Urlaubsübersicht <Jahr>“** zeigt immer für das Kalenderjahr der aktuellen Ansicht je Mitarbeiter:
  **Urlaubstage** (vertraglicher Jahresanspruch), **Übertrag**, **Genommen** und **Verblieben**.
  Mitarbeiter sehen nur ihre eigene Zeile, Admin/Bauleiter alle.
- Als Urlaubstage zählen Werktage (Mo–Fr) mit einer **genehmigten** Urlaubs-Abwesenheit im Jahr, **ohne Feiertage**
  und Wochenenden (ein Urlaub von Mo–Fr über einen Feiertag zählt also z. B. 4 statt 5 Tage). Offene oder abgelehnte
  Anträge zählen nicht.
- **Übertrag & Verfall:** Resturlaub aus einem Jahr wird ins Folgejahr übertragen und kann dort **bis einschließlich
  31.03.** genommen werden – danach verfällt er. Urlaub zwischen 01.01. und 31.03. wird zuerst vom Übertrag abgezogen,
  der Rest vom laufenden Jahresanspruch. In der Spalte „Übertrag“ steht der noch verfügbare Übertrag samt Frist
  (z. B. `7` mit „aus 2025“ und „bis 31.03.2026“); ist er abgelaufen, steht dort `0` mit Hinweis „x aus 2025 verfallen“ und
  er zählt nicht mehr zu „Verblieben“. Der Übertrag wird über die Jahre fortgeschrieben (ein Übertrag, der im
  Frühjahr genommen wurde, mindert nicht zusätzlich den neuen Jahresanspruch).
- Noch bevorstehende Urlaubstage werden mitgezählt und unter „Genommen“ als „davon x geplant“ ausgewiesen.
  Übersteigt die Summe den Anspruch, erscheint der negative Rest rot als „x Tage über Anspruch“.
- Krankheitstage zählen nicht auf die Urlaubstage.
- **Eintritt/Austritt:** Die Felder werden auf der Seite **Mitarbeiter** (nur Admin) gepflegt und sind optional
  (leer = unbefristet bzw. weiterhin beschäftigt). Für das Eintritts- und Austrittsjahr wird der Jahresanspruch
  **anteilig nach Kalendermonaten** berechnet, in denen das Arbeitsverhältnis besteht (angefangene Monate zählen voll:
  Eintritt 15.07. → 6/12 = 15 Tage bei 30; Austritt 31.03. → 3/12 = 7,5 Tage); die Spalte „Urlaubstage“ zeigt dann
  z. B. `15` mit „Tage (6/12 Monate)“. Urlaubstage vor dem Eintritt bzw. nach dem Austritt zählen nicht, und vor
  Eintritt/nach Austritt gibt es weder Anspruch noch Übertrag. Auf der Mitarbeiter-Karte erscheinen die Daten als
  „Eintritt: … / Austritt: …“ und bei vergangenem Austrittsdatum das Badge „Ausgetreten“.
- **Lohn / Gehalt (nur Administratoren):** Auf der Seite **Mitarbeiter** kann der Administrator je Mitarbeiter die
  Vergütungsart **Lohn** (Stundenlohn, €/Std.) oder **Gehalt** (Monatsgehalt, €/Monat) und den Betrag erfassen
  (`users.pay_type`, `users.pay_amount`). Die Angaben erscheinen nur auf der Mitarbeiter-Karte und im
  Bearbeiten-Fenster für Administratoren; die API liefert `pay_type`/`pay_amount` ausschließlich an Administratoren
  (`GET /api/users`; für Bauleiter fehlen die Felder, `GET /api/auth/me` enthält sie nie). Pflege nur über die
  Admin-Endpunkte `POST/PUT /api/users`; Bauleiter und Mitarbeiter erhalten dort `403`.
- Hinweise zur Berechnung: Der Jahresanspruch je Jahr entspricht immer dem aktuell hinterlegten Wert
  (keine Historisierung). Die Übertragshistorie beginnt mit dem ersten Jahr, für das Abwesenheiten erfasst sind
  (sonst mit dem laufenden Jahr) – Jahre davor werden nicht als „verfallen“ ausgewiesen. Beim Blick auf ein
  Folgejahr erscheint der Übertrag aus dem laufenden Jahr als „voraussichtlich“.

**Bestellungen / Preisvereinbarungen (Projektdetails)**

- **Übersicht:** Admin/Bauleiter sehen auf der Projektseite den einklappbaren Bereich **„Bestellungen / Preisvereinbarungen“** (direkt vor den Lieferscheinen). Er listet die Bestellungen des Projekts mit **Bestellnummer** (`BE-<Jahr>-<NNN>`), **Lieferant**, **Datum**, **Anzahl Positionen**, **Netto-Summe**, **Status** (Bestellt/Storniert) und Aktionen: **PDF** (`GET /api/projects/:id/bestellungen/:bestellungId/pdf`, Datei `Bestellung_<Nummer>.pdf` mit Briefpapier-Kopf und -Fußzeile, Lieferant, Vorhaben, Positionstabelle, Netto/USt./Brutto und Hinweis; bei Stornierung mit Hinweisbanner), **Stornieren/Reaktivieren** und **Löschen**. Die Zusammenfassung zeigt Anzahl, aktive Bestellungen und Netto-Summe (ohne stornierte).
- **Bestellung anlegen:** Über **„Bestellung anlegen“** öffnet sich ein Dialog mit allen bestellbaren Lieferantenangeboten aus den Preisanfragen der mit dem Projekt verknüpften Vorkalkulationen (je Preisanfrage + Lieferant mit mindestens einem erfassten Angebots-EP; Menge = angebotene Menge, sonst angefragte Menge). Nach der Auswahl werden Lieferant/Anschrift und Positionen (Pos., Bezeichnung, Menge, Einheit, EP/GP netto, Summe netto) als Vorschau angezeigt; optional Bestelldatum (ohne Angabe = heute) und Hinweis/Notiz. „Bestellung anlegen“ speichert eine Momentaufnahme (`kalkulation_bestellungen`, `kalkulation_bestellung_items`) inkl. Lieferantenanschrift; die laufende Nummer kommt aus `kalkulation_document_counters` (`doc_type='bestellung'`). Ohne Angebotspreise ist der Button deaktiviert (API `400`).
- **Daten & Rechte:** Die Anlage und Verwaltung erfolgt ausschließlich in den Projektdetails (nicht in der Preisanfrage/im Bereich Kalkulation). Alle Endpunkte unter `/api/projects/:id/bestellungen…` sind nur für Admin/Bauleiter zugänglich (Mitarbeiter `403`); Bestellungen anderer Projekte liefern `404`. Die Bestellungen dienen zugleich als Grundlage für die **Lieferscheinprüfung** (Bestellung beim Lieferschein auswählen, Wareneingang prüfen).

**Bauakte**

- **Ein Bereich für alle Projektdokumente:** Auf der Projektseite fasst der einklappbare Bereich **„Bauakte“** (direkt
  nach den Bestellungen / Preisvereinbarungen) die früheren Einzelbereiche Lieferscheine, Bilder, Aufmaße und Pläne und
  Dateien zusammen und ergänzt die Kategorien **Schriftverkehr** und **Dokumentation**. Die Zusammenfassung zeigt die
  Anzahl der Dokumente und Kategorien (sowie beanstandete/geprüfte Lieferscheine). Im Kopf der Bauakte und in jeder
  Kategorie (auch **Lieferscheine**) steht die Schaltfläche **„+ Datei hinzufügen“** – für **alle Rollen**. Einen
  separaten „Lieferschein hinzufügen“-Button gibt es nicht mehr; Lieferscheine werden als Kategorie im Dialog
  **„+ Datei hinzufügen“** hochgeladen. Lieferscheine aus Lagermaterial werden in der **Materialliste** über
  **„+ Lieferschein erstellen“** in der Spalte „Lieferschein“ erstellt (siehe „Lagermaterial & eigene Lieferscheine“),
  direkt als PDF in der Bauakte gespeichert und beim Klick auf ihre Kachel ohne Zwischenfenster als PDF geöffnet.
- **Kategorien als Reiter/Ordner:** Innerhalb der Bauakte wählt man über Reiter zwischen **Alle**, **Lieferscheine**,
  **Bilder**, **Aufmaße**, **Pläne und Dateien**, **Schriftverkehr** und **Dokumentation** – jeweils mit Anzahl. **Alle**
  zeigt die Kategorien mit vorhandenen Dokumenten gruppiert untereinander; eine Kategorie ohne Dokumente zeigt einen
  Hinweis und die passende Schaltfläche zum Hochladen.
- **Kategorie beim Hochladen hinterlegen:** Jede hochgeladene Datei wird einer Kategorie zugeordnet. Im Dialog
  **„+ Datei hinzufügen“** (Kopf der Bauakte oder Kategorie) gibt es das Pflichtfeld **„Kategorie“** mit den Optionen
  **Lieferscheine**, Bilder, Aufmaße, Pläne und Dateien, Schriftverkehr und Dokumentation (für alle Rollen); ein
  Kategorienwechsel behält die gewählten Dateien bei. **Erlaubte Dateitypen (in allen Kategorien gleich, auch
  Lieferscheine):** **PDF, Bilder (JPG, PNG, WebP), Word (DOC/DOCX), Excel (XLS/XLSX), PowerPoint (PPT/PPTX) und
  DWG**, max. 15 MB pro Datei (Signaturprüfung im Backend). Die Kategorie bestimmt nur die Ablage, nicht die
  Dateitypen. Bei **Lieferscheinen** wird jede Datei als eigener Lieferschein angelegt; die optionale
  Bestellzuordnung (nur Admin/Bauleiter) gilt für alle Dateien. Gespeichert wird die Kategorie bei Lieferscheinen in
  `delivery_notes`, bei allen anderen Dateien in `project_files.kind` (API-Feld `category` inkl. `category_label`).
- **Mehrere Dateien:** In den Upload-Dialogen können mehrere Dateien gleichzeitig ausgewählt werden (Datei-Auswahl mit
  Mehrfachauswahl, max. 20 Dateien pro Vorgang, max. 15 MB pro Datei); jede Datei wird einzeln hochgeladen. Bei mehreren
  Dateien entfällt das Feld „Bezeichnung“ – jede Datei erscheint unter ihrem Dateinamen; Notiz und „Für Mitarbeiter
  sichtbar“ gelten für alle Dateien. Schlägt eine Datei fehl, bleiben die noch nicht hochgeladenen Dateien im Dialog.
- **Drag & Drop:** In der geöffneten Bauakte können Dateien direkt aus dem Datei-Explorer auf den Bereich gezogen und
  abgelegt werden (Hinweiszeile am Ende der Bauakte). Beim Ziehen erscheint eine Ablagefläche („Dateien hier ablegen“)
  mit der Ziel-Kategorie; beim Ablegen öffnet sich der Dialog **„Datei hinzufügen“** mit den abgelegten Dateien als
  Vorschau – dort lassen sich Kategorie, Notiz und Sichtbarkeit noch anpassen, erst „… speichern“ lädt hoch. Die
  Ziel-Kategorie richtet sich nach dem aktiven Reiter: **Lieferscheine** (als Lieferschein), **Bilder**,
  **Aufmaße**, **Pläne und Dateien**, **Schriftverkehr** oder **Dokumentation** werden direkt vorbelegt; in **Alle**
  wird die Kategorie vorausgewählt (nur Bilder → Bilder, sonst Dokumentation) und ist im Dialog änderbar. Nicht
  unterstützte Dateien (erlaubt: PDF, JPG, PNG, WebP, Word, Excel, PowerPoint, DWG) werden mit Hinweis nicht
  übernommen. Drag & Drop steht allen Rollen in allen Kategorien zur Verfügung.
- **Schriftverkehr und Dokumentation:** Diese beiden Kategorien sind neu und verhalten sich wie **Pläne und Dateien**:
  in allen Kategorien sind dieselben Dateitypen erlaubt (PDF, Bilder (JPG, PNG, WebP), Word, Excel, PowerPoint und DWG
  bis 15 MB, Signaturprüfung); hochladen dürfen alle Rollen. Je Dokument ist für Admin/Bauleiter über **„Für Mitarbeiter sichtbar“** einstellbar, ob Mitarbeiter
  es sehen dürfen (Standard: sichtbar); von Mitarbeitern hochgeladene Dateien sind immer für Mitarbeiter sichtbar, die
  Freigabe (aus-/einblenden) steuern nur Admin/Bauleiter (`PATCH /visibility`, für Mitarbeiter `403`). Mitarbeiter sehen
  nur freigegebene Dokumente (Liste und Direktlink) und können eigene Uploads löschen.
- **Kacheln & Ansicht:** Alle Kategorien nutzen dieselbe Kachel-Übersicht (Bilder groß, PDFs/Dokumente mit Symbol und
  „PDF“- bzw. Endungs-Badge, bei Dokumenten zusätzlich der Sichtbarkeitsstatus für Admin/Bauleiter). Klick auf eine
  Kachel öffnet die große Ansicht mit Kategorie in der Kopfzeile, Metadaten, Notiz und den Aktionen der jeweiligen
  Kategorie (Lieferscheinprüfung, Sichtbarkeit umschalten, Löschen). Die Rechte je Kategorie entsprechen den
  nachfolgenden Abschnitten „Lieferscheine“, „Bilder & Aufmaße“ und „Pläne und Dateien“.

**Lieferscheine**

- Innerhalb der Bauakte bildet **„Lieferscheine“** eine eigene Kategorie mit einer Kachel-Übersicht aller hochgeladenen
  Lieferscheine. Über **„+ Datei hinzufügen“** (im Kopf der Bauakte oder in der Kategorie, Kategorie **„Lieferscheine“**)
  kann man eine Datei **auswählen** (Datei-Upload) oder **„Foto aufnehmen“** – auf dem Smartphone öffnet das direkt die
  Kamera (`capture="environment"`). Bezeichnung/Lieferant und Notiz sind optional. Mehrere Dateien können gleichzeitig
  ausgewählt oder im Reiter „Lieferscheine“ per Drag & Drop abgelegt werden; jede Datei wird als eigener Lieferschein
  angelegt (die optionale Bestellzuordnung gilt dann für alle). Lieferscheine aus dem Lager entstehen in der
  Materialliste (Spalte „Lieferschein“ → „+ Lieferschein erstellen“ bzw. Lieferschein-Option beim Material, siehe
  „Lagermaterial & eigene Lieferscheine“) und erscheinen ebenfalls in dieser Kategorie.
- Erlaubt sind **dieselben Dateitypen wie in allen anderen Kategorien: PDF, Bilder (JPG, PNG, WebP), Word
  (DOC/DOCX), Excel (XLS/XLSX), PowerPoint (PPT/PPTX) und DWG bis 15 MB** (das Backend prüft die Dateisignatur); die
  Datei wird als `BYTEA` in der Tabelle `delivery_notes` gespeichert (kein Upload-Volume nötig), die Auslieferung
  erfolgt über `GET /api/delivery-notes/:id/file` (nur angemeldet; `:id/image` bleibt für Bilder erhalten).
- **Selbst erstellte Lieferscheine (aus Lagermaterial)** werden beim Erstellen direkt als PDF-Datei gespeichert
  (`filename` = `Lieferschein_LS-XXXX.pdf`, `mime_type` = `application/pdf`, `size_bytes`, `data`, `is_stock = true`).
  Ein Klick auf ihre Kachel in der Bauakte öffnet das PDF **direkt im Browser** (`GET /api/delivery-notes/:id/pdf`,
  `Content-Disposition: inline`, neuer Tab) – ohne Zwischenfenster. Über das Papierkorb-Symbol auf der Kachel kann
  der Lieferschein (mit Bestätigung) gelöscht werden; die Menge wird dabei dem Lager wieder gutgeschrieben. Ältere
  Lager-Lieferscheine ohne gespeicherte Datei werden beim Öffnen weiterhin aus ihren Positionen als PDF erzeugt.
- Klick auf die Kachel eines **hochgeladenen Lieferscheins** öffnet die große Ansicht mit Metadaten (Dateiname,
  Größe, Person, Datum) und Notiz. Bilder werden groß angezeigt, **PDF-Lieferscheine** in einer eingebetteten
  PDF-Ansicht (zusätzlich „PDF in neuem Tab öffnen“); Word-, Excel-, PowerPoint- und DWG-Dateien erscheinen als
  Dokument-Kachel mit Endungs-Badge und werden in der Ansicht über **„Datei herunterladen“** ausgeliefert. PDFs
  (hochgeladen wie selbst erstellt) erscheinen mit „PDF“-Kennzeichnung. Löschen können Admin/Bauleiter alle
  Lieferscheine, Mitarbeiter nur ihre eigenen.
- Hochladen dürfen alle angemeldeten Rollen (z. B. direkt von der Baustelle). Beim Löschen eines Projekts werden
  seine Lieferscheine mit entfernt.
- **Lieferscheinprüfung (Wareneingang):** Beim Hochladen eines Lieferscheins können Admin/Bauleiter optional eine
  **Bestellung / Preisvereinbarung** des Projekts auswählen (Auswahl erscheint nur bei Admin/Bauleiter; Mitarbeiter
  erhalten beim Zuordnen `403`). In der Ansicht eines hochgeladenen Lieferscheins zeigt der Bereich
  **„Lieferscheinprüfung“** den Status (Prüfung offen / Geprüft / Beanstandet), den Link zur Bestellung und – für
  Admin/Bauleiter – die Schaltfläche **„Wareneingang prüfen“**. Im Prüfdialog werden die gelieferten **Mengen und
  Preise je Bestellposition** erfasst (vorbelegt mit Bestellmenge/-preis); die App vergleicht sie mit der Bestellung
  und markiert Abweichungen („Menge ±x“, „Preis ±x“). Bei Abweichungen ist „Geprüft“ gesperrt; dann ist
  **„Beanstanden“** (mit Prüfnotiz) zu wählen. Gespeichert werden Status, Prüfnotiz, Ergebnis je Position
  (`delivery_notes.check_result`), Prüfer:in und Zeitpunkt (`PUT /api/delivery-notes/:id/check` mit
  `{ status: 'geprueft' | 'beanstandet' | 'offen', check_note?, items?: [{ item_id, quantity_delivered, price_delivered }] }`;
  `offen` setzt die Prüfung zurück). Kachel und Zusammenfassung zeigen „Geprüft“/„Beanstandet“; ohne verknüpfte
  Bestellung ist nur ein Status mit Notiz möglich, aus Lagermaterial erstellte Lieferscheine werden nicht geprüft
  (`400`). Mitarbeiter sehen Status/Notiz, aber keine Bestellnummer, Positionen oder Preise (`bestellung_id`,
  `bestellung_nummer`, `check_result` sind für sie `null`).

**Bilder & Aufmaße**

- Innerhalb der Bauakte sind **Bilder** und **Aufmaße** eigene Kategorien (Kachel-Übersicht wie bei den
  Lieferscheinen).
- **Bilder:** Über **„+ Datei hinzufügen“** (im Kopf der Bauakte mit Kategorieauswahl oder in der Kategorie Bilder) kann man eine Datei **auswählen** (Datei-Upload) oder **„Foto aufnehmen“** –
  auf dem Smartphone öffnet das direkt die Kamera (`capture="environment"`). Wie in allen Kategorien sind **PDF,
  JPG/PNG/WebP, Word, Excel, PowerPoint und DWG bis 15 MB** erlaubt (Dateisignatur wird geprüft); Bilder erscheinen
  als Bildvorschau, andere Dateien als Dokument-Kachel.
- **GPS-Daten bei Bildern:** Enthält eine hochgeladene/aufgenommene Bilddatei EXIF-GPS-Koordinaten (typisch für
  Smartphone-Fotos mit aktiviertem Standort), liest das Backend diese aus und speichert sie in
  `project_files.latitude`/`longitude` (auf 6 Nachkommastellen, nur gültige Werte −90…90 / −180…180; sonst leer). Die
  Koordinaten erscheinen als Standortzeile auf der Bild-Kachel (z. B. „52,120094° N · 9,351578° O“) und in der großen
  Ansicht mit **„Auf Karte anzeigen“** (OpenStreetMap-Link). GPS-Daten werden nur bei Bilddateien in der Kategorie
  „Bilder“ übernommen (nicht bei Aufmaßen und nicht in anderen Kategorien).
- **Standort vom Smartphone abfragen (Fallback ohne EXIF-GPS):** Enthält ein Foto keine GPS-Daten (z. B. weil
  Smartphone-Kamera oder Browser den Standort nicht in die Datei schreiben), fragt die Oberfläche den **aktuellen
  Gerätestandort über den Browser** ab (Geolocation API): beim **„Foto aufnehmen“** automatisch, für Datei-Uploads über
  **„Standort abfragen“** (auch „erneut abfragen“ nach Fehler). Das Backend bevorzugt EXIF-GPS aus dem Foto und nutzt
  die vom Gerät übermittelten Koordinaten (`latitude`/`longitude` im `POST /project-files`) nur, wenn das Foto keine
  eigenen GPS-Daten enthält. Voraussetzung: Standortfreigabe im Browser und **sicherer Kontext (HTTPS oder
  localhost)** – über reines HTTP (z. B. `http://192.168.2.115:8081` auf dem Smartphone) blockieren die Browser die
  Standortabfrage; dafür ist ein HTTPS-Zugang (Reverse Proxy, `COOKIE_SECURE=true`) nötig.
- **Aufmaße:** Über **„+ Datei hinzufügen“** ebenfalls per Datei-Upload oder Kamera-Foto; erlaubt sind dieselben
  Dateitypen wie in allen Kategorien (PDF, JPG/PNG/WebP, Word, Excel, PowerPoint, DWG, max. 15 MB, Signaturprüfung).
  PDF-Aufmaße erscheinen als Kachel mit Dokument-Symbol und „PDF“-Badge und werden in einer eingebetteten PDF-Ansicht
  mit „PDF in neuem Tab öffnen“ dargestellt; Bilder groß als Bild, Office-/DWG-Dateien als Dokument-Kachel mit
  Download.
- Bezeichnung und Notiz sind beim Hochladen optional. Klick auf eine Kachel öffnet die große Ansicht mit Metadaten
  (Dateiname, Größe, Person, Datum) und Notiz; dort kann man die Datei auch löschen.
- **Speicherung & Rechte:** Die Dateien liegen als `BYTEA` in der Tabelle `project_files` (`kind` = Kategorie:
  `bild` | `aufmass` | `plan` | `schriftverkehr` | `dokumentation`, `title`, `note`, `filename`, `mime_type`,
  `size_bytes`, `data`, `visible_to_employees`, `created_by`, `created_at`; kein Upload-Volume nötig) und werden über
  `GET /api/project-files/:id/file` ausgeliefert (nur angemeldet). In allen Kategorien dürfen alle Rollen Dateien
  hochladen und ansehen; löschen dürfen Admin/Bauleiter alle Dateien, Mitarbeiter nur eigene. Beim Löschen eines
  Projekts werden seine Dateien mit entfernt.

**Pläne und Dateien**

- **„Pläne und Dateien“**, **„Schriftverkehr“** und **„Dokumentation“** sind Kategorien innerhalb der Bauakte.
  Über **„+ Datei hinzufügen“** (alle Rollen) lassen sich in allen Kategorien Dateien hochladen:
  **PDF, Bilder (JPG, PNG, WebP), Word (DOC/DOCX), Excel (XLS/XLSX), PowerPoint (PPT/PPTX) und DWG**, max. 15 MB
  (Dateisignatur wird geprüft: Bilder/PDF/DWG am Dateikopf, Office-Dateien an ZIP- bzw. OLE-Signatur passend zur
  Endung). Bezeichnung und Notiz sind optional.
- **Freigabe für Mitarbeiter:** Bei Admin/Bauleitern ist im Upload-Fenster **„Für Mitarbeiter sichtbar“** standardmäßig
  angehakt; ohne Häkchen bleibt die Datei nur für Admin und Bauleiter sichtbar. Die Freigabe lässt sich jederzeit in der
  großen Ansicht umschalten (**„Für Mitarbeiter ausblenden“** / **„Für Mitarbeiter freigeben“**,
  `PATCH /api/project-files/:id/visibility` mit `{ visible_to_employees: true | false }`). Auf der Kachel steht für
  Admin/Bauleiter der Status („Für Mitarbeiter sichtbar“ bzw. „Nur Admin & Bauleiter“). **Mitarbeiter** können in allen
  Kategorien Dateien hochladen (ohne Freigabe-Schalter – eigene Uploads sind für Mitarbeiter sichtbar), bekommen nicht
  freigegebene Dateien aber weder in der Liste (`GET /api/project-files` filtert sie heraus) noch über
  `GET /api/project-files/:id/file` (403); die Freigabe ändern können nur Admin/Bauleiter (für Mitarbeiter `403`).
  **Dokumente aus der Vorkalkulation** (Kostenvoranschlag, Angebot, Auftragsbestätigung; `kalkulation_doc_type` gesetzt)
  sind immer für Mitarbeiter ausgeblendet und lassen sich nicht freigeben (`PATCH …/visibility` mit `true` → `400`).
- **Anzeige:** Bilder groß, PDFs in der eingebetteten PDF-Ansicht mit „PDF in neuem Tab öffnen“. Word-, Excel-,
  PowerPoint- und DWG-Dateien erscheinen als Dokument-Kachel mit Endungs-Badge und werden in der Ansicht per
  **„Datei herunterladen“** ausgeliefert (`Content-Disposition: attachment`). Löschen: Admin/Bauleiter alle Dateien,
  Mitarbeiter nur eigene; beim Löschen eines Projekts werden seine Pläne und Dateien mit entfernt.

**Lagermaterial & eigene Lieferscheine (PDF)**

- Die Seite **"Material"** hat den Umschalter **"Material" | "Lagermaterial"**: unter "Material" stehen die
  Materialpositionen der Projekte (Suche, Projekt- und Art-Filter), unter **"Lagermaterial"** das Firmenlager
  (Bezeichnung, **Bestand**, Einheit, Notiz) mit eigener Suche. Pflege durch Admin/Bauleiter (Mitarbeiter: lesend).
- **Mindest- und Höchstbestand:** Je Lagermaterial können optional **Mindestbestand** und **Höchstbestand** gepflegt
  werden (`stock_items.min_stock`, `stock_items.max_stock`; jeweils ≥ 0, Mindestbestand ≤ Höchstbestand, sonst `400`).
  Die Lagermaterial-Tabelle zeigt unter dem Bestand bei Unterschreitung eine rote Warnung („unter Min. (x)“), bei
  Überschreitung eine amberfarbene („über Max. (x)“), in der Materialzeile den Rahmen („Min. x · Max. y“) und über
  der Tabelle einen Hinweis mit allen Artikeln außerhalb des Bestellrahmens. Erfasst wird das über das
  Lagermaterial-Formular; `GET/POST/PUT /stock-items` liefern `min_stock`/`max_stock` für alle Rollen (Preise weiterhin
  nur für Admin/Bauleiter).
- Jede Materialposition hat eine **Art**: **Vom Lager** (Material kommt aus dem eigenen Lager), **Zum Lager** (Material
  geht ins Lager, z. B. zur Entsorgung) oder **Lieferant** (vom Lieferanten direkt auf der Baustelle
  angeliefert). Bei „Lieferant“ kann im Formular ein **Lieferschein** als Datei hinterlegt werden: über **„Datei
  hinzufügen“** (PDF, JPG/PNG/WebP, Word, Excel, PowerPoint oder DWG, max. 15 MB – dieselben Dateitypen wie in der
  Bauakte) oder **„Foto aufnehmen“** direkt mit dem Smartphone. Er wird als Lieferschein des Projekts gespeichert und
  erscheint zusätzlich in der Lieferscheinliste der Projektseite; in der Materialliste (Seite „Material“ und
  Projektseite) steht dann je nach Dateityp ein Link **„PDF“**, **„Ansehen“** (Bild) oder **„Datei“**
  (Word/Excel/PowerPoint/DWG). Eine neue Datei beim Bearbeiten ersetzt die Zuordnung (das alte Dokument bleibt in der
  Projekt-Lieferscheinliste), beim Löschen des Materials bleibt der Lieferschein erhalten.
- **Lieferschein beim Material anlegen („Vom Lager“ / „Zum Lager“):** Für neue Materialien mit Art **„Vom Lager“** oder
  **„Zum Lager“** zeigt das Materialformular (Feld **„Lieferschein“**) die Option **„Lieferschein erstellen (PDF)“**
  mit Erklärung. Beim Speichern wird zusätzlich ein Lieferschein (PDF) mit dieser Materialposition (Menge/Einheit)
  erzeugt, direkt als PDF-Datei gespeichert und mit dem Material verknüpft; er erscheint in der Bauakte unter
  „Lieferscheine“ (Klick öffnet das PDF direkt) und in der Materialzeile unter „Lieferschein“ als **PDF**-Link.
  - **Vom Lager:** Die Menge wird vom passenden Lagerartikel (gleiche Bezeichnung + Einheit) abgebucht; fehlt der
    Artikel oder ist der Bestand zu gering, wird das Material nicht angelegt (`400`/`409` mit Meldung).
  - **Zum Lager:** Die Menge wird wie gewohnt dem Lager gutgeschrieben; der Lieferschein ändert den Bestand nicht.
  Die Option gibt es nur beim Anlegen; beim Bearbeiten von Materialien wird kein neuer Lieferschein erzeugt.
- **Material in den Projektdetails verbuchen / bearbeiten / löschen:** In der **Materialliste** der Projektseite können
  **alle Rollen** über **„+ Material hinzufügen“** Material für das Projekt erfassen (öffnet das Materialformular mit
  dem Projekt vorbelegt; Mitarbeiter ohne Preisfeld, `POST /api/materials` ignoriert den Preis für Mitarbeiter).
  Dasselbe Material kann mehrfach verbucht werden (z. B. an verschiedenen Tagen) – jede Buchung ist eine eigene
  Materialposition mit eigenem „Verbucht am“. Über die **Aktionen der Zeile** (Stift = bearbeiten, Mülleimer = löschen)
  können **alle Rollen** Material bearbeiten oder löschen (Löschen mit Bestätigung; bei „Zum Lager“ wird die
  gutgeschriebene Menge wieder abgezogen, ein verknüpfter Lieferschein bleibt in der Bauakte). Preise sehen und ändern
  weiterhin nur Admin/Bauleiter (`PUT /api/materials/:id/price` bleibt Admin/Bauleiter); bei Mitarbeitern bleibt ein
  vorhandener Preis beim Bearbeiten erhalten. Auf der Seite „Material“ bleibt die Pflege für Mitarbeiter
  schreibgeschützt.
- **Preis in der Projekt-Materialliste:** In der Materialliste der Projektseite sehen Admin und Bauleiter die Spalte
  **„Preis / Einheit“** und können den Preis netto je Einheit direkt in der Zeile bearbeiten
  (`PUT /api/materials/:id/price` mit `{ price }`; Enter oder Klick außerhalb speichert, Esc bricht ab, leeres Feld
  entfernt den Preis). Die Änderung betrifft nur den Preis – Menge, Art, Notiz und Lagerbestand bleiben unverändert.
  Mitarbeiter sehen die Spalte nicht (API liefert `price: null`).
- **Art „Zum Lager“ → Lagermaterial:** Wird ein Material mit Art „Zum Lager“ angelegt, wird es dem Lagermaterial
  zugerechnet: Gibt es dort bereits einen Artikel mit gleicher Bezeichnung und Einheit, wird dessen Bestand um die
  Menge erhöht; sonst wird ein neuer Lagerartikel mit diesem Bestand angelegt. Beim Bearbeiten wird die Differenz
  gebucht (Menge/Name/Einheit/Art) und beim Löschen des Materials die zugerechnete Menge wieder abgezogen (nie unter
  0). Bestehende Lagermaterial-Artikel werden dabei nicht verändert, außer sie passen (Name + Einheit). Material mit
  Art „Vom Lager“ oder „Lieferant“ lässt den Lagerbestand unverändert (außer beim Anlegen mit der Lieferschein-Option
  „Vom Lager“, siehe oben). Hinweis: „Zum Lager“-Einträge, die vor dieser Funktion angelegt wurden, werden nicht
  rückwirkend übertragen – einmal bearbeiten und speichern übernimmt sie. (Bestandsabgänge aus Lagermaterial laufen
  über „+ Lieferschein erstellen“ in der Spalte „Lieferschein“ der Materialliste.)
- **„+ Lieferschein erstellen“ in der Spalte „Lieferschein“ (Materialliste):** In der **Materialliste** der
  Projektseite steht in der Spalte **„Lieferschein“** für Materialien der Art „Vom Lager“/„Zum Lager“ ohne
  Lieferschein der Button **„+ Lieferschein erstellen“** (für **alle Rollen**); Materialien mit Lieferschein zeigen
  den Link (**PDF**, **Ansehen** bei Bildern bzw. **Datei** bei Word/Excel/PowerPoint/DWG). Der Button öffnet den Dialog **„Lieferschein erstellen“** mit einer
  **Mehrfachauswahl** aller noch nicht verknüpften Materialien „Vom Lager“/„Zum Lager“ desselben Tages („Verbucht am“,
  das angeklickte Material ist vorausgewählt; Materialien mit vorhandenem Lieferschein sind deaktiviert). Optional
  Bezeichnung (sonst automatisch „Lieferschein – <Datum>“ bzw. „Lieferschein – <Materialname>“), **Empfänger** (mit
  Kunde/Adresse des Projekts vorbelegt) und Notiz. Beim Erstellen wird **ein gemeinsamer Lieferschein (PDF)** mit
  allen ausgewählten Materialpositionen angelegt (`POST /api/materials/delivery-note`, `delivery_note_items.material_id`)
  und zusätzlich in der **Bauakte** unter „Lieferscheine“ gespeichert; alle beteiligten Materialzeilen zeigen danach
  den **PDF**-Link. Bestand: „Vom Lager“-Positionen werden vom passenden Lagerartikel abgebucht (fehlt er → `400`, zu
  wenig Bestand → `409`, Transaktion wird zurückgerollt), „Zum Lager“-Positionen wurden dem Lager bereits bei der
  Materialbuchung gutgeschrieben (keine weitere Bestandsänderung).
- **Bestandsführung:** Beim Erstellen wird der Bestand der gewählten Artikel abgebucht; reicht der Bestand nicht,
  bricht die Erstellung mit `409` und Meldung ab (z. B. „Nicht genügend Bestand für ‚Rollrasen‘: verfügbar 12 m²,
  angefordert 20 m².“). Wird der Lieferschein gelöscht, wird die Menge dem Lager wieder gutgeschrieben. Die
  Positionen werden als Momentaufnahme (Name, Menge, Einheit) gespeichert – spätere Änderungen oder Löschen des
  Lagermaterials ändern bestehende Lieferscheine nicht.
- **PDF direkt in der Bauakte:** Selbst erstellte Lieferscheine werden beim Anlegen mit `pdfkit` als A4-PDF erzeugt
  und direkt in `delivery_notes` gespeichert (`filename`, `mime_type`, `size_bytes`, `data`, `is_stock = true`). Ein
  Klick auf die Kachel öffnet das PDF direkt (`GET /api/delivery-notes/:id/pdf`, standardmäßig `inline`; mit
  `?download=1` als Download) – ohne Zwischenfenster; die Kachel zeigt „PDF“ und die Dateigröße. Inhalt: **Briefpapier-Kopf** (Foto-Kopf auf Seite 1, kompakter Kopf auf Folgeseiten; `server/src/briefpapier.js`), Nummer (`LS-0001`), Datum,
  Empfänger, Projekt, Positionstabelle (Pos., Menge, Einheit, Bezeichnung), Notiz, Unterschriftszeilen und eine schmale
  Dokument-Fußzeile mit Seitenzahl (ohne Kontakt-, Steuer- oder Bankdaten). Bereits gespeicherte Lieferschein-PDFs in
  `delivery_notes.data` behalten ihren damaligen Stand; neu erzeugte Lieferscheine (und der Fallback ohne gespeicherte Datei)
  erhalten das neue Layout.
  Hochgeladene Lieferscheine (PDF/Bild/Word/Excel/PowerPoint/DWG) haben kein erzeugtes Lager-PDF im Sinne dieser
  Funktion.
- Löschen: Admin/Bauleiter alles, Mitarbeiter nur eigene (auch selbst aus dem Lager erstellte Lieferscheine; die Menge wird dabei dem Lager wieder gutgeschrieben).

**Lexware Office: Kontakte & Übergabe des Leistungsverzeichnisses**

- **Bereich „Lexware Office“** (Navigation, nur Admin/Bauleiter, Route `/lexware`; `/buchhaltung` leitet dorthin um):
  Verbindung zur Lexware-Office-Public-API, Kontaktesynchronisation und Übersicht der Übergaben. Der frühere Bereich
  „Buchhaltung“ mit Posteingang und Rechnungen ist entfernt: In Galamanager werden **keine Rechnungen** angelegt,
  finalisiert, nummeriert oder als XRechnung erzeugt. Die früheren Tabellen für Posteingang und Rechnungen
  (`inbox_documents`, `invoices`, `invoice_items`, `invoice_counters`) werden beim Start entfernt (`DROP TABLE IF EXISTS`).
  Mitarbeiter sehen den Bereich nicht (kein Menüpunkt, Weiterleitung, API `403`).
- **Kostenvoranschlag, Angebot, Auftragsbestätigung:** entstehen weiterhin in Galamanager in der Vorkalkulation als PDF
  (`KV`/`AN`/`AB-JJJJ-NNNN`) und werden beim „Auftrag anlegen“ in der Bauakte des Projekts abgelegt. Rechnungen werden
  ausschließlich in Lexware Office geschrieben (Nummerierung, Finalisierung, E-Rechnung und GoBD-Ablage dort).
- **Verbindung:** Public API (`https://api.lexware.io`, konfigurierbare Basis-URL für Tests/Proxys), API-Schlüssel als
  Bearer-Token. Der Schlüssel wird unter **Lexware Office** hinterlegt (`accounting_settings`; wird nie im Klartext an
  die Oberfläche zurückgegeben, nur letzte 4 Zeichen) oder über `LEXWARE_API_KEY` (optional `LEXWARE_BASE_URL`) gesetzt.
  „Speichern & testen“ ruft `GET /v1/profile` auf und speichert Ergebnis/Zeitpunkt. Einstellungen, Test und
  Kontaktesynchronisation sind Administratoren vorbehalten (Bauleiter: Ansicht/Status lesbar).
- **Kontakte synchronisieren:** Kunden- und Lieferanten-Adressen werden als Lexware-Kontakte angelegt (`POST /v1/contacts`)
  bzw. bei vorhandener Verknüpfung aktualisiert (`GET` + `PUT /v1/contacts/{id}`); Rollen: Kunde → `customer`,
  Lieferant → `vendor`. Gespeichert werden `addresses.lexware_contact_id`, `lexware_version`, `lexware_synced_at`.
  Fehler einzelner Adressen werden gesammelt zurückgemeldet und blockieren die übrigen nicht.
- **LV-Übergabe als Rechnungsentwurf (Projektdetails → Leistungsverzeichnis → „Rechnung in Lexware Office“):**
  - Im Dialog werden Empfänger (Kunden-Adresse aus dem Adressverzeichnis – als Lexware-Kontakt angelegt bzw.
    wiederverwendet – oder einmalige Anschrift), Rechnungsdatum, optionales Leistungsdatum, Zahlungsziel, Steuersatz
    (Vorgabe aus dem LV-Kopf, sonst 19 %), Titel (max. 25 Zeichen), Einleitung und Hinweis gewählt; eine Vorschau zeigt
    LV-Positionen, Netto, USt. und Brutto.
  - Übertragen werden **alle Positionen außer Bedarfspositionen** (`position_type = 'bedarf'`) als Lexware-Positionen:
    OZ + Kurztext als Name (max. 255 Zeichen), Langtext als Beschreibung (max. 2.000 Zeichen, nur wenn abweichend),
    Menge (max. 4 Nachkommastellen), Einheit, EP netto und Steuersatz je Position. Die Gliederung (Los/Titel/Untertitel)
    wird als Textzeilen (`type: "text"`) mitgegeben. Die interne Kalkulation (EKT/BGK/AGK/WuG) wird nicht übertragen.
  - Voraussetzungen: verbundene Lexware-API, mindestens eine bepreiste LV-Position mit Menge; alle Positionen (außer
    Bedarf) brauchen Menge > 0 und Einzelpreis, höchstens **300 Einträge** (inkl. Gliederung) pro Rechnungsentwurf –
    sonst `400` mit konkreter Meldung. Positionen mit 0,00 € sind zulässig.
  - `POST /api/lexware/lv-invoice` sendet `POST /v1/invoices` **ohne** `finalize` (Entwurf). Rechnungsnummer,
    Finalisierung, E-Rechnung (XRechnung) und GoBD-Ablage erfolgen in Lexware Office. Der Entwurf ist über
    `https://app.lexware.de/permalink/invoices/edit/<Lexware-ID>` direkt erreichbar.
  - In Galamanager wird **keine Rechnung** gespeichert, sondern nur die Übergabe protokolliert
    (`lexware_invoice_handovers`: Projekt, Lexware-ID/-Resource-URI, Status, Empfänger, Datum, Zahlungsziel, Steuersatz,
    Netto/USt./Brutto, Positionsanzahl, Ersteller:in, Zeitpunkt). Die letzten Übergaben erscheinen im LV-Bereich des
    Projekts und auf der Seite **Lexware Office**.
- **Hinweis:** E-Rechnungen (XRechnung/ZUGFeRD) und die Rechnungsnummern vergibt Lexware Office; für XRechnung muss der
  Lexware-Kontakt die nötigen Angaben (z. B. Leitweg-ID/Lieferantennummer) besitzen.
- **PWA & mobile Schnellnavigation:**
  - **Installierbar:** `public/manifest.webmanifest` (Name, Icons 192/512, Theme-Farbe, `display: standalone`,
    Start `/`, Shortcuts für `/zeiterfassung` und `/projekte`), Service Worker `public/sw.js`
    (App-Shell-Cache `galamanager-shell-v3`, Offline-Fallback für Navigationen, API-Aufrufe werden nie gecacht),
    Meta-Tags in `index.html`, Icons `/icons/icon-192.png` und `/icons/icon-512.png`. Registrierung des Service
    Workers im Produktionsbuild.
  - **Kein Bereich „Mobil“ mehr:** Der frühere Menüpunkt und die Seite `/mobil` sind entfernt; ebenso gibt es
    keine eigenen Seiten `/bautagebuch` und `/fotos` mehr. Sämtliche früheren Mobil-Seiten und -Kernkomponenten
    (Mobilansicht, Bautagebuch-/Fotos-Seiten, Schnellerfassung) sowie ihre Styles sind entfernt; erhalten bleibt
    ausschließlich die feste **untere Schnellnavigation** mit fünf Buttons: **Dashboard**, **Projekte**,
    **Bautagebuch**, **Fotos** und **Zeiten**. Bei jedem Wechsel über die untere Leiste (auch erneut auf die aktive
    Verknüpfung) wird die Seite oben geöffnet; Bautagebuch und Fotos springen anschließend gezielt zu ihrem
    Bereich in den Projektdetails.
  - **Zugeteiltes Projekt:** `GET /api/planning/active-project` liefert das heute (Europe/Berlin) zugeteilte
    Projekt des angemeldeten Benutzers – bevorzugt der aktuell laufende Einsatz (Zeitfenster bzw. ganztägig),
    sonst der nächste Einsatz heute bzw. der zuletzt beendete. Daraus ergeben sich die Ziele der unteren Leiste:
    - **Projekte:** `/projekte/<id>` (öffnet direkt das zugeteilte Projekt; ohne Zuteilung `/projekte`).
    - **Bautagebuch:** `/projekte/<id>?section=bautagebuch` (öffnet die Projektdetails mit aufgeklapptem und
      angesprungenem Bereich **Bautagebuch**; ohne Zuteilung `/projekte`). Die Eingabe für Behinderungen/Bedenken,
      Anordnungen durch den Auftraggeber und Bemerkungen erfolgt direkt im Tag als Inline-Formular mit drei
      Textfeldern (Platzhalter wie in der früheren Mobilansicht) und „Eintragungen speichern“; genehmigte Tage
      bleiben gesperrt und zeigen die Eintragungen nur lesend. `GET /api/bautagebuch/notes` und
      `PUT /api/bautagebuch/notes` bleiben die API dafür.
    - **Fotos:** `/projekte/<id>?section=fotos` (öffnet die Projektdetails mit aufgeklappter **Bauakte** und
      aktiver Kategorie **Bilder**; ohne Zuteilung `/projekte`). Fotos werden weiterhin in der Bauakte der
      Projektdetails aufgenommen/angezeigt (Kamera, Galerie, GPS/EXIF, Kategorie „Bilder“).
    - **Zeiten:** `/zeiterfassung`.
  - **Zeiterfassung:** Die Seite `/zeiterfassung` enthält **keine** Schnellerfassungs-Maske mehr oberhalb der
    Werkzeugleiste; die Erfassung läuft über den Button **„Zeit erfassen“** (bzw. Bearbeiten in der Liste). Das
    heute zugeteilte Projekt ist im Erfassungsformular vorausgewählt, sofern vorhanden, sonst das erste laufende
    bzw. erste Projekt. Der übrige Hauptbereich bleibt erhalten: Werkzeugleiste (Woche/Monat/Jahr, Zeitraum,
    Abwesenheiten/Urlaubsantrag, Soll & Urlaub, Zeit erfassen), Zusammenfassung, **Zeiteinträge**, **Soll & Saldo**
    und **Urlaubsübersicht** (in der Jahresansicht zusätzlich die Monatsaufstellung).

**Adressen**

- Die Seite **„Adressen“** listet Kunden, Lieferanten und Mitarbeiter mit **Art** (Badge), Firma/Name, Ansprechpartner,
  Adresse, Telefon/E-Mail und Notiz. Suche (Name, Ort, Kontakt, Notiz) und Filter **Alle Adressen / Kunde / Lieferant /
  Mitarbeiter**.
- Erfassen/Bearbeiten/Löschen dürfen Admin und Bauleiter; Mitarbeiter sehen die Liste schreibgeschützt.
  Pflichtfelder sind Art und Name; E-Mail wird – falls angegeben – auf ein gültiges Format geprüft.
  Die Demo-Daten enthalten Kunden und Lieferanten (nur bei frischer Datenbank, nicht rückwirkend in bestehenden).
- **Art „Mitarbeiter“ & Verknüpfung mit dem Bereich Mitarbeiter:** Adressen können die Art **Mitarbeiter** haben
  (Auswahl im Adressformular, eigener Filter). Im Bereich **Mitarbeiter** gibt es im Anlegen-/Bearbeiten-Formular das
  Feld **„Adresse (Mitarbeiter)“** (optional; listet die Adressen der Art „Mitarbeiter“, mit Link zum Anlegen/Verwalten
  in den Adressen). Die Team-Karte zeigt die verknüpfte Adresse mit Anschrift/Kontakt; ein Klick auf den Namen öffnet
  die Adresse direkt im Bereich Adressen (`/adressen?open=<id>`). Gespeichert wird die Verknüpfung in
  `users.address_id`; wird die Adresse gelöscht oder ihre Art von „Mitarbeiter“ auf Kunde/Lieferant geändert, wird
  die Verknüpfung automatisch entfernt (`NULL`).
- **Kunden im Projekt verwenden:** Im Formular „Neues Projekt“ / „Projekt bearbeiten“ ist das eine Feld
  **„Kunde / Auftraggeber“** eine Auswahl aus den Adressen mit Art **Kunde** (Name · Ort). Die Daten kommen also
  direkt aus dem Bereich Adressen; beim Auswählen wird die Anschrift („Straße, PLZ Ort“, soweit hinterlegt)
  automatisch in die **Baustellenadresse** übernommen (dieses Feld bleibt frei editierbar). Beim Bearbeiten eines
  Projekts ist der passende Kunde (Namensvergleich) vorausgewählt. Gibt es noch keine Kunden in den Adressen, ist die
  Auswahl deaktiviert und ein Hinweis verweist auf die Seite „Adressen“. Bestehende Projekte, deren Kunde nicht in
  den Adressen steht, behalten ihren bisherigen Namen als Auswahl „… (bisheriger Eintrag)“, bis ein Kunde aus den
  Adressen gewählt wird.

**Geräte (Firmen-Geräteliste)**

- Die Seite **„Geräte“** führt die Geräteliste des Betriebs. Jedes Gerät hat eine **Art**:
  **Gerät** (Maschine/Gerät mit optionalem **Zeitwert** in €/h, z. B. Minibagger, Rasenmäher) oder
  **Kleingerät** (z. B. Heckenschere, Hochentaster). Kleingeräte werden **pauschal erfasst – ohne Zeitwert**:
  das Zeitwert-Feld entfällt im Formular („pauschal – ohne Zeitwert“), die Tabelle zeigt „pauschal“, und das Backend
  speichert für Kleingeräte immer `hourly_rate = NULL` (auch wenn ein Wert mitgeschickt wird).
  Suche und Art-Filter (Alle Arten / Gerät / Kleingerät). Pflege durch Admin/Bauleiter; Mitarbeiter: lesend.
- **Zeitwert nur für Admin/Bauleiter:** Mitarbeiter sehen den Zeitwert (€/h) nicht – auf der Seite „Geräte“ wird die
  Spalte „Zeitwert“ für sie ausgeblendet. Auch das Backend liefert für Mitarbeiter in `GET /api/devices`,
  `GET /api/project-devices` und in den Geräten der Einsatzplanung (`GET /api/planning`) `hourly_rate: null`; das
  Formular zum Erfassen/Bearbeiten ist ohnehin nur für Admin/Bauleiter zugänglich.
- **Geräteliste im Projekt (mit Zeitwert für Admin/Bauleiter):** Auf der Projektseite (Karte **„Geräteliste“** zwischen
  Materialliste und Lieferscheinen) stehen alle dem Projekt zugeordneten Geräte mit **Art**, **Verbucht am** (Datum der
  Zuordnung/Buchung), **Einsatzzeit** (Stunden auf der Baustelle, z. B. 8 h), **Preis / Zeitwert** (nur Admin/Bauleiter;
  Kleingeräte zeigen „pauschal“), Notiz und **Aktionen** (Stift = bearbeiten, Mülleimer = entfernen) für **alle Rollen**.
  Der **Preis / Zeitwert (€/h)** ist für Admin/Bauleiter direkt in der Zeile editierbar
  (`PUT /api/devices/:id/hourly-rate`; Enter oder Klick außerhalb speichert, Esc bricht ab, leeres Feld entfernt den
  Zeitwert) und gilt für die Geräteliste des Betriebs; Kleingeräte haben keinen Zeitwert. Mitarbeiter sehen die Spalte
  nicht (API liefert `hourly_rate: null`). Über **„+ Gerät hinzufügen“** (für **alle Rollen**) wählt man ein Gerät aus
  der Firmen-Geräteliste (die Auswahl zeigt nur Name und Art, keinen Zeitwert). **Dasselbe Gerät kann mehrfach verbucht
  werden** (z. B. an verschiedenen Tagen) – jede Buchung ist eine eigene Zeile mit **Verbucht am** (mit heute vorbelegt
  und änderbar), **Einsatzzeit** (Std., optional, z. B. 8) und Notiz; die eindeutige Kombination aus Projekt und Gerät
  ist entfernt (`project_devices_project_id_device_id_key` gelöscht), sodass jede Speicherung eine neue Buchung anlegt.
  Bearbeiten und Entfernen einzelner Buchungen erfolgen über die Aktionen der Zeile und sind für **alle Rollen**
  möglich (ohne Zeitwert für Mitarbeiter); beim Entfernen bleiben weitere Buchungen desselben Geräts, Einsätze in der
  Einsatzplanung und das Gerät in der Firmen-Geräteliste bestehen.
- **Automatische Zuordnung über die Einsatzplanung:** Werden Geräte bei einem Einsatz oder einer Kolonne zugeordnet,
  erscheinen sie automatisch in der Geräteliste des jeweiligen Projekts – mit **Verbucht am = Datum des Einsatzes**
  (bei Kolonnen das Kolonnen-Datum) und leerer Einsatzzeit, die sich anschließend in der Projekt-Geräteliste pflegen
  lässt. Pro Gerät und Tag wird keine doppelte Buchung angelegt; an einem anderen Einsatztag entsteht eine neue Buchung.
  Bestehende Buchungen werden nicht überschrieben (Notiz, Datum und Einsatzzeit bleiben erhalten).
  Entfernt man ein Gerät aus der Projekt-Geräteliste, bleiben bestehende Planungen unberührt; wird ein Gerät aus der
  Firmen-Geräteliste gelöscht, werden alle Zuordnungen in Projekten, Einsätzen und Kolonnen entfernt.
- **Material: Verbucht am:** In der Materialliste (Seite „Material“ und Projektseite) steht zusätzlich die Spalte
  **„Verbucht am“** mit dem Datum, an dem die Materialposition erfasst wurde (`materials.created_at`).

**Geräte & Kolonnen in der Einsatzplanung**

- **Geräte beim Einsatz:** Im Formular „Einsatz planen/bearbeiten“ (Admin/Bauleiter) gibt es unter den Zeiten eine
  Mehrfachauswahl **Geräte** (Chips mit Name, Art und Zeitwert bzw. pauschal). Zugeordnete Geräte erscheinen auf der
  Einsatzkarte („🔧 Gerät A, Gerät B“) und automatisch in der Geräteliste des Projekts (Verbucht am = Einsatzdatum).
  Im GET `/api/planning` liefert jeder Einsatz `devices: [{ id, name, kind, hourly_rate }]`; für Mitarbeiter ist
  `hourly_rate` immer `null` (Zeitwert nicht sichtbar).
- **Kolonne planen:** Über **„Kolonne planen“** in der Toolbar (Admin/Bauleiter) bildet man eine Kolonne aus
  **mehreren Mitarbeitern und Geräten**: Bezeichnung, Projekt, Datum, Beginn/Ende (oder ganztägig), beliebig viele
  aktive Mitarbeiter (Mehrfachauswahl mit Avatar) und beliebig viele Geräte, Notiz. Beim Speichern wird für jedes
  Mitglied ein eigener Einsatz mit derselben Kolonne verknüpft (`planning.crew_id`) und die Geräte werden der
  Kolonne (`crew_devices`) sowie dem Projekt zugeordnet. Auf der Planungskarte stehen der Kolonnenname als Badge
  („Kolonne Grün“) und die Geräte; in der Toolbar zählt eine Pill die Kolonnen der Woche.
- **Überschneidungsprüfung:** Für alle Mitglieder wird geprüft, ob sie am selben Tag bereits einen überschneidenden
  Einsatz haben (das Formular warnt live und deaktiviert „Kolonne planen“); das Backend prüft in einer Transaktion
  und antwortet bei Konflikten mit `409` (nichts wird angelegt/geändert).
- **Bearbeiten/Entfernen:** Klick auf eine Kolonnenkarte öffnet **„Kolonne bearbeiten“** (Mitglieder hinzufügen/entfernen,
  Geräte, Zeiten, Name, Projekt, Datum). Die Einsätze der Kolonne werden passend neu aufgebaut; entfernte Mitglieder
  verlieren ihren Kolonnen-Einsatz. Einzelne Kolonnen-Einsätze lassen sich nicht separat ändern/löschen (`409` –
  bitte die Kolonne bearbeiten). **„Kolonne entfernen“** löscht die Kolonne samt aller zugehörigen Einsätze; Geräte
  bleiben in der Geräteliste des Projekts. Mitarbeiter sehen ihre eigenen Einsätze/Kolonnen schreibgeschützt.
- **Abwesenheiten & automatische Konflikte:** `GET /api/planning?from&to` liefert zusätzlich `absences`
  (genehmigte Urlaubs-/Krankheits-Abwesenheiten im Zeitraum; Mitarbeiter nur eigene; offene/abgelehnte Anträge nicht).
  Im Wochenraster erscheinen Abwesenheiten als Chips in der Zelle („Urlaub“, „Urlaub ½“, „Krank“). Die Planung
  markiert automatisch Konflikte (rote Umrandung der betroffenen Einsätze/Zellen + Hinweis am Einsatz) und listet
  sie oben in einem Hinweisblock:
  - **abwesend eingeplant:** Einsatz an einem Tag mit genehmigtem Urlaub/Krankheit,
  - **Überschneidung:** zwei Einsätze desselben Mitarbeiters am Tag mit überschneidenden Von/Bis-Zeiten (wie in der
    Planung üblich zählen ganztägige Einsätze ohne Zeiten nicht als Überschneidung),
  - **Gerät doppelt:** gleiches Gerät am Tag in zeitlich überlappenden Einsätzen (fehlende Zeiten gelten als
    ganztägig; Mitglieder derselben Kolonne zählen als ein Einsatz),
  - **Wochenstunden überschritten:** Summe der geplanten Zeiten je Mitarbeiter in der Woche über `weekly_hours`
    (rote Anzeige „x / y h“ in der Mitarbeiterzeile und Eintrag in der Konfliktliste).
  Die Prüfung ist eine Warnung – Planen bleibt möglich; die Konfliktliste zeigt Mitarbeiter, Datum, Projekte/Zeiten
  bzw. Gerät und die überzähligen Stunden.

**Leistungsverzeichnis & GAEB-Import (GAEB-Struktur)**

Das Leistungsverzeichnis auf der Projektseite folgt der GAEB-Struktur:

- **Projekt- & Vergabekopf** (`lv_headers`, je Projekt ein Datensatz): **Bauvorhaben**, **Auftraggeber**, **Bieter /
  Auftragnehmer**, **Vergabenummer**, **GAEB-Phase** (DA 80–89), **Währung** (Standard EUR) und **USt-Satz (%)**. Die
  Kopfdaten werden beim GAEB-Import automatisch aus der Datei übernommen und können von Admin/Bauleiter über
  **„Kopfdaten bearbeiten“** gepflegt werden; sie sind für alle Rollen sichtbar.
- **Gliederungsebenen (Los / Titel / Untertitel):** Die Titel liegen als Baum in `lv_titles` (`parent_id`, `kind` =
  `los` | `titel` | `untertitel`, `title_no` = OZ der Gliederung, `name`, `sort_order`). Verschachtelte Ebenen werden
  eingerückt mit Badge „Los“, „Titel“ oder „Untertitel“ dargestellt; ein Titel kann eigene Positionen und/oder
  Untertitel enthalten. Über **„Titel hinzufügen“**, das Untertitel-Symbol an jedem Titel („Untertitel hinzufügen“)
  und **„Titel bearbeiten“** (Art, übergeordneter Titel) lassen sich Ebenen anlegen, verschieben und löschen. Löschen
  entfernt enthaltene Untertitel und Positionen; Zyklen (Titel unter sich selbst/Untertitel) lehnt das Backend ab.
- **Ordnungszahl (OZ):** eindeutige Nummerierung je Gliederung (`title_no`, z. B. „01“, „01.02“) und Position
  (`position_no`, z. B. „01.02.0010“).
- **Position (`lv_items`):**
  - **Kurztext** (`short_text`) und **Langtext** (`description`) getrennt – in der Tabelle Kurztext (fett) mit
    Langtext darunter (gekürzt, vollständiger Text als Tooltip), im Formular zwei Felder. Mindestens eines ist
    Pflicht; fehlt der Langtext, wird der Kurztext übernommen.
  - **Menge & Einheit** (`quantity`, `unit`, z. B. m², Stk.).
  - **Stunden Soll / Ist** (`hours` = Soll): Wird die Vorkalkulation **als Auftrag ins Projekt übernommen**, erhält
    jede LV-Position die kalkulierten **Lohnstunden** ihrer Vorkalkulationsposition (LV-Menge × Lohnansatz je LE,
    `lohn_hours`; 0 Stunden bzw. offene Positionen ohne Lohnansatz bleiben leer). Die Projektseite zeigt die Spalte
    **„Stunden Soll / Ist“**: oben den Soll-Wert aus der Vorkalkulation, darunter die im Bautagebuch auf die Position
    gebuchten **Ist-Stunden** (grün im Plan, rot bei Überschreitung; ohne Buchung nur den Soll-Wert). Titelzeile und
    Karte **„Leistungsverzeichnis“** zeigen Summen (z. B. „· Soll 20 h · Ist 19 h“). **Auch Mitarbeiter sehen die
    Stunden** (ohne Preise); manuell angelegte LV-Positionen ohne kalkulierte Stunden zeigen „–“.
  - **Einheitspreis (EP)** (`unit_price`, bis 4 Dezimalstellen) und **Gesamtbetrag/GB** (`total_price`, 2
    Dezimalstellen) – je nach Phase leer, geschätzt, angeboten oder beauftragt. Manuell wird der GB als `Menge × EP`
    berechnet.
  - **Positionsart** (`position_type`): **Normalposition**, **Bedarfs-/Eventualposition**, **Wahl-/Alternativposition**
    oder **Zulageposition** (Badge in der Tabelle, Auswahl im Formular). Positionen ohne GB (z. B. Bedarf ohne GB,
    Wahl) zählen nicht in die Summe.

**GAEB-Import**

- In der Karte „Leistungsverzeichnis“ gibt es die Schaltfläche **„GAEB importieren“** (Admin/Bauleiter, max. 10 MB;
  das Format wird automatisch erkannt):
  - **GAEB DA XML** – X81–X89 (`.x81` … `.x89`, `.xml`; gängig X83/X84/X86). XML-Namespaces werden ignoriert; UTF-8
    sowie ISO-8859-1/Windows-1252 werden korrekt dekodiert.
  - **GAEB 90** – altes Textformat mit 80-Zeichen-Sätzen (`.d81` … `.d89`; gängig D83/D84/D86): Sätze 11/12
    (Gliederung), 21 (Position), 22/23 (Preise), 24 (Unterbeschreibung), 25 (Kurztext), 26 (Langtext), OZ-Maske aus
    Satz 00. DOS- (CP850) und ANSI-Dateien (Windows-1252) werden automatisch erkannt.
  - **GAEB DA 2000** – Schlüsselwortformat (`.p81` … `.p89`; gängig P83/P84/P86): `LVBereich`-Hierarchie, `Position`
    mit `[OZ]`, `[Menge]`, `[ME]`, `[EP]`, `[GB]`, `[Kurztext]`, `[Langtext]` (RTF wird bereinigt), Gliederungslängen
    aus `LVGlied`.
- **Kopfdaten beim Import:** XML aus `PrjInfo/NamePrj` (Bauvorhaben), `Award/DP` (Phase), `AwardInfo` (Währung,
  ggf. Vergabenummer), `OWN` (Auftraggeber), `CTR` (Bieter), `BoQInfo/Totals/VAT` (USt.); GAEB 90 aus Satz 00
  (Phase), 01 (Vergabenummer), 02 (Bauvorhaben), 03 (Auftraggeber), 04 (Bieter), 08 (Währung); GAEB 2000 aus
  `PrjInfo/Name`, `Vergabe/DP` + Währung, `AG`/`AN` (`Name1`), `LVInfo/USt`.
- **Gliederung:** XML-Kategorien (`BoQCtgy`) werden als Baum übernommen (mehrere `BoQ` → oberste Ebene `los` mit Name
  aus `BoQInfo/Name`; einzelne `BoQ` → `titel` mit `untertitel` darunter). GAEB 90 baut den Baum aus der OZ-Stufe der
  Sätze 11/12 (`01` → Titel, `01.01` → Untertitel). GAEB 2000 nutzt die Verschachtelung der `LVBereich`-Blöcke.
- **Positionen:** OZ inkl. Index (`RNoIndex`), Kurztext (`OutlineText` / Satz 25 / `[Kurztext]`) und Langtext
  (`DetailTxt` / Satz 26 / `[Langtext]`) getrennt; technische Kennzeichen (`ComplTSA/B`, `OutlTSA/B`) werden ignoriert.
  Ohne Text wird „Position {OZ}“ gesetzt.
- **Positionsarten beim Import:** XML `Provis` (`WithoutTotal`/`WithTotal`) → **Bedarf**, `ALNSerNo > 0` → **Wahl**;
  GAEB 90 `POSART2` E/M → **Bedarf**, `POSART1` A → **Wahl** (`G` = Grundposition zählt als Normal), `Z` → **Zulage**;
  GAEB 2000 `[Provis]`/`[ALNSerNo]`/`[PosArt]`. Eine **Zulageposition** hat in GAEB keine eigene Kennzeichnung und
  wird bei Bedarf manuell gewählt.
- **Preise:** XML `UP` (EP) und `IT` (GB); GAEB 90 Satz 23/22: EP in Spalten 13–22 plus Zehntel-Cent in Spalte 23, GB
  in Spalten 25–36; GAEB 2000 `[EP]`/`[GB]`. Fehlt der GB bei normalen Positionen (bzw. Bedarf mit GB), wird
  `Menge × EP` berechnet; bei Wahl- und Bedarfspositionen ohne GB bleibt er leer.
- **Sichtbarkeit der Preise:** Spalten Einheitspreis/Gesamtpreis, Titel- und Gesamtsummen sehen nur Admin/Bauleiter;
  Mitarbeiter erhalten in `GET /api/lv` `unit_price: null` und `total_price: null` (Kopfdaten, Gliederung,
  Kurz-/Langtext, Menge/Einheit, **zur Verfügung stehende Stunden** und Positionsart sehen sie).
- **Bestehendes LV:** Sind bereits Gliederungspunkte vorhanden, fragt das Import-Fenster, ob **angehängt** (Standard;
  bestehende Titel, Positionen und Kopfdaten bleiben, fehlende Kopfdaten werden ergänzt) oder **ersetzt** wird
  (löscht Gliederung/Positionen und ersetzt die Kopfdaten). Der Import läuft in einer Transaktion; bei Fehlern bleibt
  alles unverändert. Schutzgrenzen: max. 1.000 Gliederungspunkte / 20.000 Positionen.

**Baustellen-Cockpit, Zeitvorgabeliste & Bedarfsliste**

- **Baustellen-Cockpit** (`GET /api/projects/:id/cockpit`, nur Admin/Bauleiter; auf der Projektseite als einklappbarer Bereich direkt unter dem Wetter; für Mitarbeiter weder sichtbar noch abrufbar – `403`):
  - **Kennzahlen:** Auftragssumme (netto), Deckungsbeitrag (bzw. Ergebnis vor Fixkosten bei Zuschlagskalkulation 2) mit Quote, Stunden Ist / Soll und erfasste Materialkosten (Buchungen mit Preis).
  - **Stunden (Bautagebuch):** Soll-Stunden aus den LV-Positionen (bzw. aus der verknüpften Vorkalkulation, falls im LV keine Stunden hinterlegt sind) gegen die im Bautagebuch als Vertragsarbeiten erfassten Stunden inkl. Fortschrittsbalken, offenen Stunden, Über-Soll-Stunden, Vertragsarbeiten ohne LV-Position und nicht vertraglichen Stunden.
  - **Deckungsbeitrag & Ergebnis:** Umsatz, Herstellkosten (EKT + BGK), Deckungsbeitrag, Fixkosten (AGK in % vom Umsatz), Gewinn/Verlust nach Fixkosten, Soll-/Ziel-DB je Stunde und die zugehörigen Ergebniswerte sowie Stunden bis Soll-/Ziel-DB (wie in der Deckungsbeitragsrechnung der Vorkalkulation). Bei Zuschlagskalkulation 2 werden Umsatz, Herstellkosten, Selbstkosten und Ergebnis vor Fixkosten ausgewiesen.
  - **Prognose-DB:** Mindert den Deckungsbeitrag um die mit dem durchschnittlichen Lohnkostensatz (Lohn-Einzelkosten ÷ kalkulierte Lohnstunden) bewerteten Stunden über dem Stundenansatz.
  - **Kosten nach Kostenart:** Plan-EKT je Kostenart (Lohn, Gerät, Material, Sonstiges, Pflanze, Entsorgung, Fremdleistung) im Vergleich zu erfassten Ist-Kosten: Lohn = Bautagebuch-Vertragsstunden × Ø-Lohnsatz, Material = Materialbuchungen mit Preis, Gerät = Geräteeinsätze × Stundensatz (mit Plan-/Ist-Gerätestunden aus Zeit-Bestandteilen).
  - **Stunden-Soll/Ist je LV-Position:** Tabelle mit Soll, Ist, Rest bzw. Über-Soll, Auslastung in % und Status (offen, im Plan, über Soll, ohne Ansatz); Positionen ohne Stundenansatz und ohne Buchung werden ausgeblendet.
  - **Mitarbeiterstunden:** Summe der nicht abgelehnten Zeiteinträge je Mitarbeiter.
  - **Ohne verknüpfte Vorkalkulation** werden Stunden-Soll/Ist und die erfassten Material-/Gerätekosten trotzdem berechnet; ein Hinweis erklärt, dass Kosten und Deckungsbeitrag eine verknüpfte Vorkalkulation („Als Auftrag übernehmen“) benötigen.
- **Zeitvorgabeliste als PDF** (`GET /api/projects/:id/zeitvorgabe-pdf`, nur Admin/Bauleiter; Schaltfläche **„Zeitvorgabeliste“** im Cockpit): LV-Positionen in Gliederungsreihenfolge mit Positionsnummer, Kurz-/Langtext, Menge, Einheit, **Zeitansatz je Einheit** (Summe der Lohn-Bestandteile der zugeordneten Vorkalkulationsposition; Minuten werden in Stunden umgerechnet; ersatzweise Soll-Stunden ÷ Menge), **Stunden Soll** und Lohnansatz-Bestandteilen als Zusatzzeile; Titelzeilen mit Summe der zugehörigen Soll-Stunden (inkl. Untertiteln) und Gesamtsumme. Funktioniert auch ohne verknüpfte Vorkalkulation (dann aus den LV-Stunden).
- **Bedarfsliste als PDF** (`GET /api/projects/:id/bedarfsliste-pdf`, nur Admin/Bauleiter; Schaltfläche **„Bedarfsliste“** im Cockpit, erfordert eine mit dem Projekt verknüpfte Vorkalkulation, sonst `409`): aggregiert die Bestandteile der Vorkalkulation × LV-Menge (ohne Lohn) nach Kostenart – **Material, Pflanzen, Geräte, Fremdleistungen, Entsorgung, Sonstiges** – gruppiert nach Beschreibung und Einheit inkl. verwendeter LV-Positionen; Zeit-Bestandteile (z. B. Geräte in `h`) werden als Stundenbedarf summiert. Ohne Verluste/Verschnitt/Zuschläge.

**Kalkulation (Vorkalkulation, Zuschlagskalkulation 1/2 & Dokumente)**

- **Zugriff nur Admin/Bauleiter:** Der Menüpunkt **"Kalkulation"** (`/kalkulation`) erscheint in der Navigation nur für Admin und Bauleiter. Mitarbeiter sehen ihn nicht; direkte Aufrufe von `/kalkulation` bzw. `/kalkulation/:id` leiten auf das Dashboard um, und alle Endpunkte unter `/api/kalkulation` antworten für Mitarbeiter mit `403`.
- **Status der Kalkulation:** Jede Vorkalkulation und jeder Nachtrag hat einen Status, der in der Übersicht (Status-Auswahl direkt in der Tabelle) und in der Detailansicht (oben neben der Kalkulationsnummer) eingestellt werden kann: **Entwurf** (Standard), **Eingereicht**, **Beauftragt**, **Abgelehnt** (farbige Auswahl, `PUT /api/kalkulation/:id/status`). Beim **"Als Auftrag übernehmen"** wird der Status automatisch auf **Beauftragt** gesetzt; bestehende Kalkulationen mit verknüpftem Projekt wurden einmalig auf **Beauftragt**, alle übrigen auf **Entwurf** gesetzt (`kalkulationen.status`).
- **Reiter:** **Übersicht** (Kennzahlen und Tabelle aller Vorkalkulationen und Nachträge mit Nummer, Bezeichnung, Kunde, **Status-Auswahl**, Angebotssumme, Dokument, Projekt/Auftrag, Nachträgen und Aktionen – **Öffnen** und **Löschen** mit Rückfrage; das Löschen eines Nachtrags entfernt auch eine eventuell ins Projekt übernommene LV-Kopie), **Stammdaten**, **Arbeitsbereiche** und (nur Admin) **Jahresplanung**. Der frühere Reiter „Kalkulationen“ ist entfernt; die Liste der Vorkalkulationen ist Teil der Übersicht.
- **Stammdaten** (`kalkulation_stammdaten`): Grundlage für die Vorkalkulation mit den sieben Teilleistungen **Lohn**, **Gerät**, **Material**, **Sonstiges**, **Pflanze**, **Entsorgung** und **Fremdleistung** (intern `fremdunternehmer`); je Eintrag Bezeichnung, Einheit (z. B. `h`, `min`, `m²`, `Stück`, `pauschal`), **Preis netto je Einheit** und optionale Notiz. Pflege durch Admin/Bauleiter (Tabelle mit Suche und Kostenart-Filter). Beim ersten Start werden 18 Beispiel-Stammdaten angelegt (z. B. Facharbeiter 32 €/h, Pflastersteine 28,50 €/m², Minibagger 38 €/h, Hainbuche 45 €/Stück, Entsorgung Bauschutt 35 €/m³), sofern die Tabelle leer ist.
- **Stammdatenpositionen (vorkalkuliert):** Im Reiter **Stammdaten** lassen sich zusätzlich zu den Kostenart-Teilleistungen **Stammdatenpositionen** anlegen/bearbeiten/löschen – wiederverwendbare Positionen mit **Kurztext** (Pflicht, intern `description`), optionalem **Langtext** (`long_text`), **Einheit**, optionaler Notiz, optionalem **Arbeitsbereich** (für die Vorkalkulation) und **mindestens einem Bestandteil** (Teilleistung). Bestandteile werden je **1 Einheit der Stammdatenposition** erfasst: Kostenart, optionale Auswahl aus den Kostenart-Stammdaten (übernimmt Bezeichnung, Einheit und Preis, danach frei änderbar) oder manuell, Bezeichnung, **Menge je Einheit**, Einheit und **EKT-/Katalogpreis netto je Einheit**; die Vorschau zeigt EKT/BGK/AGK/WuG/Netto je Einheit und live den **vorkalkulierten Preis je Einheit** mit dem Ansatz des gewählten Arbeitsbereichs (ohne Arbeitsbereich Standardansatz Z1 ungleich). Die Tabelle listet je Stammdatenposition **Kurztext** (mit Langtext-Auszug, falls hinterlegt), Einheit, Anzahl Bestandteile, EKT, vorkalkulierten EP netto, Arbeitsbereich und Notiz; über den Pfeil lassen sich Langtext und Bestandteile mit ihren Werten aufklappen. Löschen einer Teilleistung lässt Stammdatenpositionen und deren Bestandteile mit den gespeicherten Werten bestehen (`stammdaten_id` wird `NULL`); Löschen einer Stammdatenposition lässt bereits in LV-Positionen übernommene Bestandteile unverändert.
- **Vorkalkulation anlegen:** Bezeichnung (Pflicht), optional **Arbeitsbereich** (dessen Ansatz wird als Kopie übernommen), Kunde aus den Adressen (Name/Anschrift werden übernommen und bleiben editierbar), Baustellenadresse, Beschreibung und Hinweise (erscheinen auf den PDFs). Die Nummer wird automatisch vergeben: `K-<Jahr>-<NNN>`.
- **Arbeitsbereiche (dritter Reiter "Arbeitsbereiche"):** Kalkulationsgrundlage je Tätigkeitsfeld (z. B. `AB-01 GaLaBau`, Dachbegrünung, Pflege) mit **Kalkulationsverfahren** (`Zuschlagskalkulation 1` oder `2`), **Verteilung** (`gleichbelastend` / `ungleichbelastend`), Zuschlagssätzen **BGK** (Baustellengemeinkosten), **AGK** (Allgemeine Geschäftskosten), **WuG** (Wagnis und Gewinn), **Pflanzenpreisberechnung** (Katalogpreis mit EK-Rabatt + Zuschlägen bzw. Katalogpreis abzgl. VK-Rabatt) und **Deckungsbeitrags-Parametern** (Fixkosten/AGK in % vom Umsatz, Soll-DB/Std., Ziel-DB/Std.). Anlegen/bearbeiten/löschen nur Admin/Bauleiter; beim ersten Start wird `AB-01 GaLaBau` mit Standardwerten angelegt (Z1 ungleich: BGK Lohn 15 % Gemeinkostengeräte + 55 % variable Restgemeinkosten, Gerät 20 %, Material 8 %, Sonstiges 10 %, Pflanze 10 %, Entsorgung 8 %, Fremdleistung 5 %; AGK 8 % und WuG 5 % je EKT der Kostenart; EK-Rabatt 0 %, Fixkosten 12 %, Soll-DB 35 €/Std., Ziel-DB 45 €/Std.).
- **Kalkulationsansatz des LV (einklappbar):** Der Bereich "Kalkulationsansatz" (ohne Zusatz und ohne Untertitel/Beschreibung) ist über den Pfeil/Kopf ein- und ausklappbar (beim Aufruf der Vorkalkulation eingeklappt; der Kopf zeigt Verfahren, Verteilung und Arbeitsbereich). Neue Vorkalkulationen übernehmen den gewählten Arbeitsbereich (Kopie in `kalkulationen.ansatz`); der Ansatz ist je LV änderbar (Verfahren, Verteilung, Sätze, Pflanzen, DB-Parameter, USt.) und wird mit „Kalkulationsansatz speichern“ übernommen. „Werte aus Arbeitsbereich übernehmen“ setzt den Ansatz auf den gewählten Arbeitsbereich zurück. Wird der Arbeitsbereich später geändert, bleiben bestehende LVs unverändert; beim Löschen eines Arbeitsbereichs behalten LVs ihren Ansatz. **Kostenarten/Teilleistungen:** Lohn, Gerät, Material, Sonstiges, Pflanze, Entsorgung, Fremdleistung (Stammdaten mit Einheit und Preis netto je Einheit; die bisherigen Entsorgungs-Beispieldaten werden der Kostenart Entsorgung zugeordnet).
- **Zuschlagskalkulation 1:** Je Bestandteil EKT (Einzelkosten der Teilleistung); Zuschläge jeweils in % der EKT: BGK (bei Lohn aufgeteilt in Gemeinkostengeräte + variable Restgemeinkosten bzw. bei ungleichbelastend je Kostenart; bei gleichbelastend ein Satz für alle), AGK und WuG (bei gleichbelastend je ein Satz, bei ungleichbelastend je Kostenart) → `EKT + BGK + AGK + WuG = Kalkulationspreis`. **Deckungsbeitragsrechnung:** `Umsatz − Herstellkosten (EKT + BGK) = Deckungsbeitrag (DB)`; `DB − Fixkosten (AGK in % vom Umsatz) = Gewinn/Verlust`; alternativ `DB − Soll-DB/Std. × Baustellenstunden` bzw. `DB − Ziel-DB/Std. × Baustellenstunden`; zusätzlich werden die Stunden bis Soll-/Ziel-DB (`DB ÷ Soll-/Ziel-DB/Std.`) ausgewiesen. Baustellenstunden = Σ Lohn-Menge je LE × LV-Menge der Position (Einheit `h`; `min` wird /60 gerechnet). In der Deckungsbeitragsrechnung der Vorkalkulation werden die **Baustellenstunden (Lohn)** in der Zusammenfassung **fett hervorgehoben** (eigene hervorgehobene Zeile).
- **Zuschlagskalkulation 2:** `EKT + BGK (%, je Kostenart bzw. gleich) = Herstellkosten (HK)`; `HK + AGK (% der HK, gleichbelastend) = Selbstkosten (SK)`; `SK + WuG (% der SK, gleichbelastend) = Kalkulationspreis`. Lohn-BGK optional aufgeteilt in Kleingeräte + sonstige Kosten.
- **Pflanzen (Preisberechnung):** Einstellung im Kalkulationsansatz: `kalkulieren` (Katalogpreis abzgl. EK-Rabatt = EKT, danach BGK/AGK/WuG) oder `katalog_vk` (Katalogpreis abzgl. VK-Rabatt = Preis, ohne Zuschläge). Lohn-/Material-Teilleistungen können zusätzlich an Pflanzenpositionen erfasst werden.
- **Abweichende Zuschläge je Position (nur API/Datenmodell):** `ansatz_override` (BGK/AGK/WuG je Kostenart bzw. AGK-/WuG-Prozentsätze bei Z2) bleibt im Datenmodell und in der API (`PUT/DELETE /api/kalkulation/:id/positions/:positionId/ansatz`) erhalten und wird bei der Berechnung berücksichtigt; der Abschnitt **„Zuschläge der Position“** wird im Kalkulationsdialog nicht mehr angezeigt (die LV-Tabelle kennzeichnet weiterhin „abw. Zuschläge“).
- **Leistungsverzeichnis der Vorkalkulation:** Der Bereich **„Leistungsverzeichnis“** ist wie das LV in den Projektdetails aufgebaut: Gliederungsebenen **Los / Titel / Untertitel** als Baum (Nummer/OZ, Bezeichnung, Art), je Gliederungspunkt Positionen mit **Pos./OZ, Kurztext, Langtext, Menge, Einheit und Positionsart** (Normal-/Bedarfs-/Wahl-/Zulageposition) sowie Aktionen (Position hinzufügen, Untertitel hinzufügen, Titel/Position bearbeiten, löschen). Gelöschte Titel entfernen ihre Untertitel, Positionen und Bestandteile (Kaskade). **Ordnungszahlen (OZ) werden automatisch nummeriert:** Beim Anlegen über die Oberfläche sind die OZ-Felder schreibgeschützt; neue oberste Titel erhalten fortlaufend `01`, `02` …, Untertitel hierarchisch `01.01`, `01.02`, `01.01.01` …, Positionen innerhalb eines Titels `<Titel-OZ>.<4-stellig in 10er-Schritten>` (z. B. `01.01.0010`, `01.01.0020`, direkt unter Titel `01`: `01.0010`). Auch die API vergibt die OZ automatisch, wenn `title_no`/`position_no` fehlt oder leer ist; bestehende OZ (z. B. aus GAEB-Importen oder Altdaten) bleiben beim Bearbeiten erhalten, sofern keine neue OZ übergeben wird. **Verschieben per Drag & Drop:** Jeder Titel und jede Position hat einen Zieh-Griff (Griff-Symbol). Titel lassen sich innerhalb ihrer Geschwister oder in einen anderen Titel/auf die oberste Ebene ziehen (oberes/drittes Drittel des Ziel-Titels = davor/danach, Mitte = als Untertitel); eigene Untertitel sind als Ziel gesperrt. Positionen lassen sich innerhalb ihres Titels oder in einen anderen Titel ziehen (auf eine Position = davor/danach, auf einen Titel = ans Ende der Positionen dieses Titels). Beim Verschieben bleiben die OZ zunächst unverändert. **Button „OZ neu nummerieren“** (in der Kopfzeile des Leistungsverzeichnisses auf einer Ebene mit „GAEB importieren“, „GAEB exportieren“ und „Titel hinzufügen“) vergibt alle Titel- und Positions-OZ nach der aktuellen Reihenfolge neu: oberste Titel `01`, `02` …, Untertitel `01.01` …, Positionen je Titel fortlaufend `<Titel-OZ>.0010`, `.0020` … (API `POST /kalkulation/:id/renumber`). **Direktbearbeitung in der LV-Tabelle:** Titelbezeichnung, **Menge**, **Einheit** und **EP Netto** lassen sich direkt in der Zeile bearbeiten (ohne Stift/Modal): Speichern per Enter oder Verlassen des Feldes, Abbrechen mit Escape. Menge/Einheit aktualisieren die Position sofort (GP = Menge × EP; Lohnstunden = Menge × Lohnansatz je LE). Ein manuell eingegebener **EP Netto** überschreibt den kalkulierten Preis als `price_override` (Kennzeichnung „EP manuell“ in LV und Kalkulationsdialog); das Feld leeren setzt den EP wieder auf die Kalkulation aus den Bestandteilen zurück. Die manuelle Preisabweichung erscheint in der Preisermittlung als eigene Zeile „Manuelle Preisänderung (EP-Override)“ und ist in Zuschlägen/Kalkulationspreis netto enthalten. **Neue Position aus Stammdatenposition:** Im Dialog **„Neue Position“** lässt sich optional eine **Stammdatenposition (vorkalkuliert)** auswählen (Auswahl zeigt Einheit, Bestandteile und vorkalkulierten EP). Beim Auswählen werden **Kurztext, Langtext (bzw. Kurztext, falls kein Langtext hinterlegt) und Einheit** aus der Stammdatenposition übernommen (bleiben vor dem Speichern anpassbar) und beim Anlegen alle **Bestandteile (Menge je LE, Einheit, EKT-Preis)** automatisch mit in die neue LV-Position übernommen; berechnet wird mit dem Kalkulationsansatz der Vorkalkulation. Die Auswahl erscheint nur beim Anlegen (nicht beim Bearbeiten) und ist in derselben Transaktion wie die Position (bei unbekannter Stammdatenposition `404`, ohne Bestandteile `400`).
- **GAEB-Import (wie Projektdetails):** Über **„GAEB importieren“** lassen sich **GAEB DA XML (.x81–.x89, .xml)**, **GAEB 90 (.d81–.d89)** und **GAEB 2000 (.p81–.p89)** bis 10 MB importieren. Übernommen werden Gliederungsebenen, Positionen (OZ, Kurz-/Langtext, Menge, Einheit, Positionsart) sowie Kopfdaten (Bauvorhaben, Auftraggeber, Bieter, Vergabenummer, Phase, Währung, USt.). Modus **Anhängen** fügt die Titel hinten an (fehlende Kopfdaten werden ergänzt), **Ersetzen** löscht das vorhandene LV inkl. Bestandteile und ersetzt es. Importierte Preise werden nicht als Kalkulation übernommen – die Positionen werden anschließend mit den Stammdaten kalkuliert. **GAEB-Export:** **„GAEB exportieren“** gibt das LV als GAEB DA XML 3.3 aus – **X84** (Angebotsabgabe mit kalkulierten Preisen EP/GP) oder **X83** (Angebotsaufforderung ohne Preise), Datei `LV_<Kalkulationsnummer>.x84` bzw. `.x83`, inkl. Kopf, Hierarchie/OZ, Texten, Mengen, Einheiten, Positionsarten (Bedarfs-/Wahlpositionen) und – bei X84 – Preisen. Ein Export ohne LV liefert `409`.
- **Positionen mit Stammdaten kalkulieren:** Über **„Kalkulieren“** an einer LV-Position öffnet sich der Kalkulationsdialog. Die **sechs Kalkulationswerte EKT, BGK, AGK, WuG, EP netto (je Einheit) und GP netto (Position)** stehen in einem **einklappbaren Bereich** (beim Öffnen eingeklappt; Kopf „Kalkulationswerte (6 Felder)“ mit den Feldnamen, Aufklappen zeigt die sechs Karten). Im Kopf des Dialogs stehen Positionsart, Verfahren und Status; **Menge, Einheit, Kurztext und Langtext/Beschreibung der LV-Position lassen sich dort direkt bearbeiten** und mit **„Positionsdaten speichern“** übernehmen („Zurücksetzen“ verwirft die Eingaben; solange Änderungen ungespeichert sind, ist der Positionswechsel gesperrt). Über die **Fußzeile** lässt sich bei geöffnetem Fenster zwischen den LV-Positionen navigieren (**„Vorherige“/„Nächste“**, Zähler „Position X von Y“); die **Pfeiltasten** ←/↑ (vorherige) und →/↓ (nächste) wechseln ebenfalls die Position, außer wenn der Fokus in einem Eingabefeld/Select liegt (dort bleiben die Tasten für Cursor/Auswahl reserviert). Jede Position wird beim Wechsel frisch geladen (Scroll/Formular beginnen oben). **Aus Stammdatenposition übernehmen:** Über Auswahl einer Stammdatenposition und „Bestandteile übernehmen“ werden alle deren Bestandteile (Menge je LE, Einheit, EKT-Preis, ggf. Stammdatenbezug) als Teilleistungen an die LV-Position angehängt; die Preise werden dort mit dem Kalkulationsansatz des LV bzw. der Position berechnet (nicht mit dem Vorschau-Arbeitsbereich der Stammdatenposition). Zusätzlich lassen sich **Teilleistungen / Kalkulationsbestandteile je Einheit der LV-Position** direkt anlegen (Kostenart Lohn/Gerät/Material/Sonstiges/Pflanze/Entsorgung/Fremdleistung, optionale Auswahl aus den Stammdaten – übernimmt Bezeichnung, Einheit und Einzelkosten-/Katalogpreis, danach frei änderbar – Bezeichnung, **Menge je LE / Mengen- bzw. Zeitansatz je Einheit der LV-Position** (z. B. 0,10 h/m², 1,05 m²/m² – nicht die Gesamtmenge der Position), Einheit, Preis netto je Einheit); der Bereich **„Bestandteil hinzufügen“** ist dabei standardmäßig **kompakt eingeklappt** und zeigt alle Felder/Vorschau erst nach Klick auf die Kopfzeile (beim Bearbeiten eines Bestandteils klappt er automatisch auf; nach dem Hinzufügen/Speichern wieder eingeklappt); Bestandteile können bearbeitet und entfernt werden. Positionen ohne Bestandteile gelten als **offen** und zählen mit 0,00 €; die LV-Tabelle kennzeichnet „kalkuliert“ (mit Anzahl Bestandteilen) oder „offen“. **Stundenübersicht:** Die Spalte **„Stunden“** der LV-Tabelle zeigt je Position die kalkulierten **Lohnstunden für die Gesamtmenge** (LV-Menge × Lohnansatz je LE, `lohn_hours`; offene Positionen „–“); die LV-Kopfzeile weist die Summe aller Positionen als **Lohnstunden** aus, und im Kalkulieren-Fenster steht „Stunden gesamt“ (Gesamtmenge) neben Positionsart/Verfahren/Status. Stammdaten-Änderungen/-Löschungen wirken nur auf neue Bestandteile; bestehende behalten ihre gespeicherten Werte (Snapshot, `stammdaten_id` wird beim Löschen `NULL`).
- **Berechnung (Bestandteile je Einheit der LV-Position):** Jeder Bestandteil berechnet **eine Einheit der LV-Position**, nicht den Gesamtpreis: EKT je LE = `Menge je LE × EKT-Preis je Einheit` (2 Stellen; bei Pflanzen ggf. nach EK-Rabatt bzw. Katalogpreis abzgl. VK-Rabatt); BGK je LE (Z1: `EKT × BGK%`; Z2: `EKT × BGK%`, HK-Anteil = EKT + BGK); AGK je LE (Z1: `EKT × AGK%`; Z2: `HK × AGK%`, SK-Anteil = HK + AGK); WuG je LE (Z1: `EKT × WuG%`; Z2: `SK × WuG%`); Netto je LE = EKT + BGK + AGK + WuG. Je LV-Position: **EP netto = Summe der Bestandteile je LE** (Kalkulationspreis je Einheit); **GP netto = LV-Menge × EP netto**; EKT/BGK/AGK/WuG der Position werden je Einheit ausgewiesen. **Gesamtsummen je Kostenart** = Anteil je LE × LV-Menge der Position (EKT/BGK/AGK/WuG/Netto); Gesamtsummen EKT, BGK, Herstellkosten (EKT + BGK), AGK, Selbstkosten (HK + AGK), WuG, **Kalkulationspreis netto = Summe der Positions-GP**, USt. und Brutto. Die Oberfläche kennzeichnet in Tabelle, Statistik, Vorschau und Formular alles als „je LE / je Einheit“ (LV-Tabelle: EP netto = je LE, GP netto = Positionsgesamtpreis); im Kalkulationsdialog Teilleistungen mit EKT/BGK/AGK/WuG/EP/Netto je LE, Live-Vorschau, „Preisermittlung“ (Kostenarten + Summenstufen) und bei Z1 die „Deckungsbeitragsrechnung“.
- **PDF-Dokumente:** Pro Vorkalkulation lassen sich **Kostenvoranschlag**, **Angebot** und **Auftragsbestätigung** als PDF ausgeben (`GET /api/kalkulation/:id/pdf?type=kostenvoranschlag|angebot|auftragsbestaetigung`). **Rechnungen werden nicht als PDF exportiert:** Der Dokumenttyp `rechnung` ist entfernt (`type=rechnung` liefert `400`), und in der Oberfläche gibt es keine Rechnungs-Karte mehr. Beim ersten Ausgeben je Art wird eine fortlaufende Nummer erzeugt (`KV-2026-0001`, `AN-2026-0001`, `AB-2026-0001`, Nummernkreis je Art und Jahr) und mit Datum gespeichert (`kalkulation_documents`, Zähler `kalkulation_document_counters`); jedes weitere Ausgeben erzeugt eine neue Nummer. Rechnungen werden ausschließlich in Lexware Office geschrieben; die Übergabe des Projekt-LV als Rechnungsentwurf ist im Abschnitt „Lexware Office“ beschrieben. Das PDF enthält den Briefpapier-Kopf (Foto-Kopf auf Seite 1, kompakter Kopf auf Folgeseiten), Dokumenttitel, Nummer/Datum, Empfänger, Vorhaben/Kalkulation/Baustelle (und Projektnummer, falls bereits Auftrag), die **Gliederungsebenen Los / Titel / Untertitel** als Überschriftenzeilen in LV-Reihenfolge und die **LV-Positionen** mit OZ, Kurztext/Langtext, Menge, Einheit sowie **kalkulierten Netto-Verkaufspreisen** (EP/GP), Zwischensumme netto, USt., Gesamtbetrag brutto, Hinweise, Schlusstext, Gruß, die vollständige Briefpapier-Fußzeile (Kontakt, Steuer, Bank) und bei mehrseitigen Dokumenten Seitenzahlen „Seite X von Y“ (mehrseitige Tabellen mit wiederholtem Kopf). Die interne Zuschlagskalkulation/Bestandteile erscheinen nicht auf dem Kunden-Dokument. Ohne LV-Positionen liefert die API `409`. Ausgegebene Dokumente werden in der Vorkalkulation mit ihrer jeweils letzten Nummer und Datum angezeigt; **„Erneut ausgeben“** erzeugt ein **neues Dokument mit der nächsten Nummer** desselben Typs/Jahres (z. B. `AN-2026-0002`, Datei `Angebot_AN-2026-0002.pdf`) und ein neues PDF – der Inhalt kann sich geändert haben. **Archivierung in der Bauakte:** Ist die Vorkalkulation mit einem Projekt verknüpft, wird jedes ausgegebene Dokument automatisch als **eigene Datei** in `project_files` (`kind='plan'`, „Pläne und Dateien“, `visible_to_employees=FALSE`, `kalkulation_id`, `kalkulation_doc_type`) abgelegt; Dateien früherer Ausgaben bleiben unverändert (Titel z. B. `Angebot AN-2026-0001`, `Angebot AN-2026-0002`). Mitarbeiter sehen diese Dokumente weder in der Bauakte noch über den Direktlink (`403`), und die Freigabe lässt sich für sie nicht umschalten (`PATCH /project-files/:id/visibility` → `400`).
- **EFB-Formblätter (Buttons „EFB 221“ und „EFB 223“, amtliche VHB-Fassung 2023):** Im Bereich **Dokumente** stehen zwei Buttons **„EFB 221“** und **„EFB 223“** bereit; sie erzeugen die Formblätter als PDF (Download, jederzeit erneut abrufbar, ohne Dokumentnummer/Datenbankeintrag; ohne LV-Positionen deaktiviert bzw. API `409`) und füllen sie automatisch aus der Vorkalkulation. **Vorlage sind die unveränderten amtlichen Formblätter 221 und 223 aus dem VHB Bund, Ausgabe 2017, Stand 2023** (FIB „Formulare für Dritte“, heruntergeladen von fib-bund.de, abgelegt unter `server/src/assets/efb/221.pdf` und `223.pdf`). Layout, Linien, Schwarz-/Weiß-Optik, Formularnummern und Fußzeilen („© VHB – Bund – Ausgabe 2017“) bleiben unangetastet; es wird **kein Firmenlogo** ergänzt. Eingetragen werden ausschließlich schwarze Texte (Helvetica) in die vorgesehenen Felder; die interaktiven Formularfelder der Vorlage werden dafür entfernt.
  - **EFB 221 (Preisermittlung bei Zuschlagskalkulation, 2 Seiten):** Kopf mit Bieter (`bidder` bzw. Firmenname), Vergabenummer, aktuellem Datum, Baumaßnahme (Titel der Vorkalkulation) und Leistung (Beschreibung bzw. Titel). **1.1 Mittellohn ML** = gewichteter durchschnittlicher Lohnansatz der Lohnbestandteile (€/h; `min` wird ×60 auf €/h umgerechnet); **1.2 Lohngebundene Kosten** und **1.3 Lohnnebenkosten** = 0 % (werden in der Kalkulation nicht separat erfasst); **1.4 KL = ML**; **1.5 Zuschlag auf KL** = Gesamtzuschlag Lohn aus 2.4; **1.6 VL = KL × (1 + 1.5 %)**. **2.1** BGK, **2.2** AGK, **2.3.1 Gewinn** = WuG des Kalkulationsansatzes (2.3.2/2.3.3 = 0 %), **2.4 Gesamtzuschläge** je Kostenart (bei Z1 gewichtete Nominalsätze, bei Z2 effektive Zuschläge auf die EKT umgerechnet); die im Formblatt durchgestrichene Zeile 2.3 bleibt unverändert. **3.1:** Verrechnungslohn und Gesamtstunden werden in der zweiten Zeile neben dem vorgedruckten „x“ eingetragen, das Produkt (VL × Gesamtstunden) in der Spalte Angebotssumme; **3.2–3.5** Einzelkosten, Gesamtzuschläge in % und Angebotssumme je Gruppe; **Angebotssumme ohne Umsatzsteuer** = Netto-Summe der Kalkulation. Die vorgedruckten Zeilen für Erläuterungen werden mit Erstellungsdatum/Verfahren, Zuordnung, ML/Lohnzusatzkosten-Hinweis und WuG-Zusammenfassung befüllt. Zuordnung: Lohn = Lohn; Stoffkosten = Material + Pflanze; Gerätekosten = Gerät; Sonstige Kosten = Sonstiges + Entsorgung; Nachunternehmerleistungen = Fremdleistung.
  - **EFB 223 (Aufgliederung der Einheitspreise):** Kopf mit Bieter, Vergabenummer, Datum, Baumaßnahme und Leistung; je LV-Position in Gliederungsreihenfolge in die 15 Zeilen des amtlichen Blatts: **OZ, Kurzbezeichnung, Menge, Mengeneinheit, Zeitansatz** (= Lohnstunden je Mengeneinheit), **Löhne, Stoffe, Geräte, Sonstiges** (jeweils Teilleistungen inkl. Zuschläge je Mengeneinheit; Sonstiges enthält auch Entsorgung und Fremdleistung) und **Angebotener Einheitspreis (Sp. 6–9)** (= kalkulierter EP); offene Positionen bleiben in den Kosten-/Wertspalten leer. Reicht das amtliche Blatt (15 Zeilen) nicht aus, werden weitere identische amtliche Blätter mit denselben Kopfdaten angehängt (fortlaufende Zeilen).
- **Als Auftrag übernehmen:** Der Button **„Als Auftrag übernehmen“** (aktiv, sobald mindestens eine LV-Position vorhanden ist) legt in einer Transaktion automatisch ein **Projekt** an: Projektnummer `GA-<Jahr>-<NNN>` (nächste freie Nummer), Name = Bezeichnung der Vorkalkulation, Kunde, Baustellenadresse, Beschreibung, Status `geplant`, Farbe aus der Projektpalette. Das **LV wird 1:1 ins Projekt übernommen**: LV-Kopf (Bauvorhaben, Auftraggeber, Bieter – GAEB-Bieter bzw. „abel. – Ihr Landschaftsgärtner“, Vergabenummer, Phase, Währung, USt.), alle Gliederungsebenen (Los/Titel/Untertitel mit Nummern, Namen, Reihenfolge) und Positionen (OZ, Kurz-/Langtext, Menge, Einheit, Positionsart) mit den **kalkulierten Preisen** (`unit_price` = EP netto je Einheit, `total_price` = GP netto = LV-Menge × EP) und den **zur Verfügung stehenden Stunden** (`hours` = kalkulierte Lohnstunden der Position, sofern größer 0). Offene, nicht kalkulierte Positionen werden ohne Preis (`NULL`) übernommen; die Warnung im Dialog nennt die Anzahl. Die LV-Summe entspricht der Netto-Summe der kalkulierten Positionen. Das Projekt erscheint sofort unter **Projekte** und in der Projektliste; Mitarbeiter sehen das LV ohne Preise. **Automatische PDF-Ablage unter „Pläne und Dateien“:** Bei der Auftragserteilung werden Kopien von **Angebot** und **Auftragsbestätigung** (Dokumentnummer/Datum werden falls nötig neu vergeben, sonst bestehende übernommen) sowie – **nur falls bereits vorhanden** – vom **Kostenvoranschlag** als PDF erzeugt und in `project_files` mit `kind='plan'` und **`visible_to_employees=FALSE`** im Projekt abgelegt (Titel `Angebot AN-…`, `Auftragsbestätigung AB-…`, `Kostenvoranschlag KV-…`, Dateinamen `Angebot_AN-….pdf` usw., Notiz „Automatisch bei Auftragserteilung aus Vorkalkulation K-… übernommen.“). Sie erscheinen in den Projektdetails im Bereich **„Pläne und Dateien“** mit Status „Nur Admin & Bauleiter“ und sind für **Mitarbeiter nicht sichtbar** (weder Liste noch Direktlink, API `403`); die Freigabe lässt sich für diese Dokumente nicht umschalten. Ein nicht vorhandener Kostenvoranschlag wird nicht neu angelegt. Wird ein Kostenvoranschlag, Angebot oder eine Auftragsbestätigung später in der Kalkulation erneut ausgegeben, entsteht ein neues Dokument mit der nächsten Nummer und eine neue Datei in der Bauakte (`kalkulation_id`/`kalkulation_doc_type`); die bisherigen Dateien bleiben erhalten. Beim Auftragsanlegen wird das jeweils zuletzt ausgegebene Dokument (bestehende Nummer) archiviert; neu angelegte Angebote/Auftragsbestätigungen erhalten eine neue Nummer. Die Ablage erfolgt in derselben Transaktion wie Projekt/LV-Anlage. Die Vorkalkulation ist danach mit dem Projekt verknüpft (Status *Auftrag*, Link „Zum Projekt“, Button ausgeblendet); ein zweiter Auftrag wird mit `409` abgelehnt. Wird die Vorkalkulation später gelöscht, bleiben Projekt und LV bestehen; wird das Projekt gelöscht, bleibt die Vorkalkulation ohne Projektverknüpfung erhalten.
- **Datenbank & Migration:** `kalkulation_arbeitsbereiche`, `kalkulation_stammdaten`, `kalkulation_stammdaten_positionen` (vorkalkulierte Stammdatenpositionen inkl. `long_text`), `kalkulation_stammdaten_position_components` (Bestandteile je Einheit der Stammdatenposition), `kalkulationen` (inkl. GAEB-Kopfdaten `bidder`/`tender_number`/`phase`/`currency`, `arbeitsbereich_id`, `ansatz` JSONB), `kalkulation_titles`, `kalkulation_positions` (inkl. `ansatz_override` JSONB und `price_override` für manuell überschriebenen EP netto), `kalkulation_components`, `kalkulation_documents`, `kalkulation_document_counters` (werden beim Start automatisch angelegt). Frühere flache `kalkulation_items` werden ins LV übernommen (Titel „Leistungsverzeichnis“, je alte Zeile eine LV-Position mit einem Bestandteil gleicher Kostenart/Menge/Preis) und die alte Tabelle geleert. Bestehende Vorkalkulationen erhalten automatisch einen `ansatz` (bisherige Zuschläge als BGK je Kostenart in Zuschlagskalkulation 1 / ungleichbelastend, AGK/WuG/DB 0); Entsorgungs-Beispieldaten werden der Kostenart Entsorgung zugeordnet. **Umstellung auf Bestandteile je Einheit:** Einmalig (`component_basis`) werden vorhandene Bestandteil-Mengen durch die Positionsmenge geteilt (bzw. aus alten flachen Positionen mit Menge 1 übernommen), sodass sich die bisherigen Positionspreise nicht ändern; neue Bestandteile werden direkt als Menge je LE erfasst. Dokumentnummern berücksichtigen beim Zählen vorhandene Nummern (keine Kollision mit bereits ausgegebenen Dokumenten). Löschen einer Vorkalkulation entfernt LV, Bestandteile und Dokumentnummern; Löschen eines Titels entfernt Untertitel/Positionen/Bestandteile; Löschen eines Arbeitsbereichs lässt LVs mit ihrem gespeicherten Ansatz bestehen.

**Direktbearbeitung, Kopfdaten, Preise & Preisanfragen (Erweiterung)**

- **LV-Direktbearbeitung:** Im Leistungsverzeichnis der Vorkalkulation sind **Titelbezeichnung, Kurztext, Langtext, Menge, Einheit und EP Netto** direkt in der Zeile bearbeitbar (ohne Stift/Modal). Kurztext: einzeilig (Enter speichert, Escape verwirft); Langtext: mehrzeilig (Strg+Enter speichert, Escape verwirft, Verlassen des Feldes speichert ebenfalls). Menge/Einheit/EP wirken sofort auf GP, Lohnstunden und Summen; ein manueller EP überschreibt den kalkulierten EP (`price_override`, Kennzeichnung „EP manuell“), Leeren stellt die Kalkulation wieder her. Kurz- oder Langtext dürfen einzeln geleert werden, solange mindestens einer der beiden Texte gefüllt bleibt.
- **Kopfdaten im Leistungsverzeichnis:** Die Vorkalkulation zeigt im Bereich Leistungsverzeichnis wie die Projektdetails einen **Projekt- & Vergabekopf** (Baumaßnahme, Auftraggeber, Bieter/Auftragnehmer, Vergabenummer, Leistung, Datum, Phase, Währung/USt.) mit Button **„Kopfdaten bearbeiten“**. Die Felder werden beim **GAEB-Import** aus der Datei des Auftraggebers übernommen (XML: `PrjInfo/LblPrj`, `OWN/AwardNo`, `BoQInfo/LblBoQ`, `BoQInfo/Date`; GAEB 90: Satz 02 Projektbezeichnung, Satz 00 Vergabenummer, Satz 01 LV-Bezeichnung/LV-Datum; GAEB 2000: `PrjInfo/Bez`, `VergabeNr`, `LVInfo/Bez`, `LVInfo/Datum`) und beim GAEB-Export wieder mitgeschrieben. **Bieter** ist standardmäßig **„Sebastian Abel, In der Clamm 14, 68766 Hockenheim“** (auch für bestehende Vorkalkulationen/Projekt-LV-Kopfdaten ohne eigenen Bieter gesetzt).
- **Kalkulationsansatz:** Überschrift „Kalkulationsansatz“ und Ein-/Ausklapp-Pfeil stehen vertikal mittig auf einer Linie mit den Statusangaben rechts (z. B. Zuschlagskalkulation 1, Ungleichbelastend, AB-01 · GaLaBau 2027).
- **EFB 221/223:** Der Kopf verwendet Bieter, Vergabenummer, Datum, Baumaßnahme und Leistung aus den Kopfdaten (Datum als `DD.MM.YYYY`, Fallback auf das heutige Datum, falls kein Datum hinterlegt ist). Die **Erläuterungen bei EFB 221 bleiben leer** (kein automatischer Text mehr).
- **Adressen (Kommunikationsdaten wie im Adress-Manager):** Zusätzlich zu Telefon/E-Mail gibt es **Telefon 2 (geschäftlich), Mobiltelefon, Fax (geschäftlich), E-Mail 2 und Webseite/Homepage** (Telefon und Fax max. 60 Zeichen, Webseite max. 300, E-Mail 1/2 werden geprüft); Anzeige in der Adressliste mit passenden Symbolen, Suche berücksichtigt alle Felder.
- **Preise in Material und Geräten:** **Material** (Materialpositionen) und **Lagermaterial** haben ein optionales Feld **Preis (netto je Einheit)**; **Geräte** haben **Preis / Zeitwert (€/h)** (bisher Zeitwert, Kleingeräte weiterhin pauschal ohne Preis). **Mitarbeiter sehen und hinterlegen keine Preise:** Die Spalten/Formularfelder sind für sie ausgeblendet, das Backend liefert `price`/`hourly_rate` für Mitarbeiter als `null`, und Schreibzugriffe sind `403` (Admin/Bauleiter).
- **Einheitliche Stammdaten-Eingabemaske:** Neue Einträge werden im Reiter **Stammdaten** sowohl über **„+ Stammdaten“** oben rechts (Kostenarten-Stammdaten) als auch über **„+ Stammdaten“** an einem Katalog-Ordner (Katalogartikel) mit derselben Eingabemaske angelegt und bearbeitet: **Kostenart, optionale Artikelnummer, Bezeichnung, Einheit, Preis netto je Einheit und optionale Notiz** (gleiche Feldreihenfolge, Hinweise, Platzhalter und Schaltflächen; nur der Zielort unterscheidet sich). Die frühere Auswahl **„Aus Material übernehmen“ / „Aus Geräte übernehmen“** im Stammdaten-Formular gibt es nicht mehr. Materialien/Lagermaterial-Artikel und Geräte mit hinterlegtem Preis erscheinen weiterhin in den Dialogen **„Bestandteil hinzufügen“** (LV-Position und Stammdatenposition) in der Auswahl **„Aus Stammdaten“** (Gruppen „Material & Lagermaterial (Hauptbereich)“ bzw. „Geräte (Hauptbereich)“) und übernehmen Bezeichnung, Einheit und Preis als freie Teilleistung (ohne `stammdaten_id`). Ebenso werden die Einträge aus den **Katalogen** (siehe unten) passend zu ihrer Kostenart (Lohn, Gerät, Material, Pflanze usw.) in "Aus Stammdaten" unter der Gruppe **"Katalog: <Katalogname>"** angeboten und mit Artikelnummer, Bezeichnung, Einheit und Preis übernommen.
- **Kataloge als Ordner in den Kostenarten-Stammdaten (z. B. je Baustoffhändler / Lieferant):** Kataloge sind kein eigener Bereich, sondern Teil der **Kostenarten-Stammdaten** im Reiter **Stammdaten**. Über die Ordnerleiste **„Kataloge als Ordner“ → „Neuer Katalog“** werden Kataloge angelegt (Bezeichnung, optionale Notiz); in der Stammdaten-Tabelle erscheinen sie als aufklappbare **Ordnerzeilen** (Badge „Katalog“, Anzahl Einträge) mit ihren Einträgen darunter eingerückt (Kostenart, Artikelnummer, Bezeichnung, Einheit, Preis, Notiz) – zwischen bzw. vor den normalen Stammdaten-Zeilen. Je Eintrag werden **Kostenart** (Lohn, Gerät, Material, Sonstiges, Pflanze, Entsorgung, Fremdleistung), optionale **Artikelnummer**, **Bezeichnung** (Pflicht), **Einheit** (Pflicht), **Preis netto je Einheit** (Pflicht, ≥ 0) und optionale Notiz (z. B. Gebinde, Lieferzeit) gepflegt; Anlegen/Bearbeiten/Löschen erfolgt über **„+ Stammdaten“** am Ordner bzw. an der Zeile. Kataloge werden bei „Alle Kostenarten“ sowie bei jedem Kostenart-Filter angezeigt, sofern sie Einträge dieser Kostenart enthalten (leere Kataloge bei Material); die Suche berücksichtigt Katalogname, Artikelnummer, Bezeichnung, Einheit, Notiz und Kostenart. Das Löschen eines Katalogs entfernt seine Einträge (bereits in Kalkulationen übernommene Bestandteile bleiben erhalten). Die Katalogeinträge stehen in der Vorkalkulation unter **„Bestandteil hinzufügen“ → „Aus Stammdaten“** (Gruppe „Katalog: …“) passend zur Kostenart zur Verfügung. Gespeichert in `kalkulation_kataloge` und `kalkulation_katalog_artikel` (API unter `/api/kalkulation/kataloge…`).
- **Zeilen verschieben (Kostenarten-Stammdaten und Kataloge):** Die Zeilen der Kostenarten-Stammdaten und die Katalog-Ordner lassen sich über den Zieh-Griff links in der Zeile per Drag & Drop in eine gemeinsame Reihenfolge bringen (obere/untere Hälfte der Zielzeile = davor/danach). Die Reihenfolge wird über `sort_order` in `kalkulation_stammdaten` und `kalkulation_kataloge` gespeichert (`PUT /api/kalkulation/stammdaten/order` mit der vollständigen Liste `{ items: [{ type: 'stamm' | 'katalog', id }] }`); neue Stammdaten und Kataloge werden hinten angefügt. Zum Sortieren müssen Suche und Kostenart-Filter zurückgesetzt sein (sonst ist der Griff deaktiviert). Die bisherige Anzeige (Kataloge oben, danach die Stammdaten nach Kostenart/Name) wurde einmalig als Startreihenfolge übernommen. **In Katalog-Ordner verschieben:** Zieht man eine Stammdaten-Zeile auf die mittlere Zone eines Katalog-Ordners (Hinweis „In Katalog … verschieben“), wird sie in den Katalog verschoben und dort zum Katalogeintrag (`POST /kalkulation/stammdaten/:id/in-katalog`; Kostenart, Artikelnummer, Bezeichnung, Einheit, Preis und Notiz bleiben erhalten); obere/untere Randzone sortiert weiterhin davor/danach. Über das Ordner-Symbol in der Katalogeintrag-Zeile lässt sich ein Eintrag zurück in die Stammdaten verschieben (`POST /kalkulation/kataloge/:id/artikel/:artikelId/in-stammdaten`; Artikelnummer und Notiz bleiben erhalten, der Eintrag wird hinten angefügt). Bereits verwendete Bestandteile in Kalkulationen behalten ihre gespeicherten Werte. **Stammdatenpositionen** (vorkalkulierte Positionen) haben ebenfalls einen Zieh-Griff links und werden getrennt sortiert (`sort_order`, `PUT /kalkulation/stammdaten-positionen/order` mit `{ ids }`); neue Positionen werden hinten angefügt.
- **Preisanfragen per E-Mail:** Im LV-Kopf öffnet **„Preisanfragen“** den Bereich Preisanfragen/Preisspiegel. Eine neue Preisanfrage wählt beliebige **LV-Positionen** (Momentaufnahme aus OZ, Kurz-/Langtext, Menge, Einheit) und **Lieferanten aus den Adressen** (Art Lieferant, mit hinterlegter E-Mail-Adresse); optional Bezeichnung, Betreff, Nachricht und Antwortfrist. Jede Preisanfrage wird gespeichert (Status je Lieferant: offen / angefragt / Angebot erhalten).
  - **E-Mail-Versand:** Der Button **„Per E-Mail senden“** öffnet direkt das **E-Mail-Programm** (`mailto:` an den ersten Lieferanten, weitere im BCC) mit Betreff und Anschreiben **ohne Positionsliste**. Da `mailto:` keine Anhänge setzen kann, werden **Preisanfrage-PDF** (Blankett mit Menge/Einheit, ohne EP/GP; je Lieferant) und **GAEB-Datei (.x83) mit den angefragten Positionen** zusätzlich zum Anhängen heruntergeladen; die Lieferanten werden als angefragt markiert. In der Oberfläche wird **kein `.eml`-Entwurf** mehr heruntergeladen (der API-Endpunkt `GET /kalkulation/preisanfragen/:pfId/eml` bleibt für den direkten EML-Versand vorhanden; ebenso `POST /kalkulation/preisanfragen/:pfId/send` für SMTP mit PDF- und GAEB-Anhang). Preisanfrage-PDF und GAEB-Datei sind außerdem einzeln abrufbar. Das Preisanfrage-PDF zeigt die Gliederung (Los / Titel / Untertitel) als Überschriftenzeilen (bei älteren Preisanfragen ohne gespeicherten Titelpfad aus dem aktuellen LV der Vorkalkulation ergänzt) und hat denselben Briefkopf wie das Angebot: oben links das **Firmenlogo** in großer Breite (ohne Namen), oben rechts **PREISANFRAGE** mit Datum und Vorgang, darunter links der Lieferant und rechts das **Vorhaben** (Projekt-/Bezeichnung, Kalkulation, ggf. Baustelle und Projektnummer); nach „Mit freundlichen Grüßen“ steht **„abel. – Ihr Landschaftsgärtner“**. Die E-Mail-Texte schließen weiterhin mit dem Namen des Bieters (ohne Anschrift).
  - **Preisspiegel:** Für jede gespeicherte Preisanfrage lässt sich der **Preisspiegel** als Matrix (Positionen × Lieferanten) pflegen: Angebots-EP netto und optional abweichende Angebotsmenge je Lieferant/Position; Status wechselt bei Eingabe eines Preises automatisch auf „Angebot erhalten“. Der **günstigste Preis je Position wird fett**, der **teuerste kursiv** dargestellt, zusätzlich Summe je Lieferant (EP × angefragte bzw. Angebotsmenge). **"Preisanfrage speichern"** speichert Preise/Mengen/Status. In der **Übersicht** lassen sich Preisanfragen per Checkbox auswählen; der Button **„Preisspiegel“** neben **„Neue Preisanfrage“** erzeugt ein gemeinsames Querformat-PDF (`Preisspiegel_<Kalkulationsnummer>.pdf`), das die Preise der ausgewählten Preisanfragen je Position **nebeneinander** gegenüberstellt (günstigster Preis fett, teuerster kursiv, Summen je Lieferant). Ein separates Preisspiegel-PDF je einzelner Preisanfrage gibt es nicht; die Matrix im geöffneten Bereich dient der Pflege der Angebotspreise. Die Übersichtstabelle vergleicht die verschiedenen Preisanfragen zusätzlich über die Spalte **"Angebote (netto)"** (günstigstes Angebot mit Lieferant, Anzahl und höchstes Angebot); der Button heißt **"Öffnen"**, Preisanfragen können gelöscht werden.
- **Datenbank:** Neue Tabellen `kalkulation_preisanfragen`, `kalkulation_preisanfrage_positions`, `kalkulation_preisanfrage_suppliers`, `kalkulation_preisanfrage_offers`, `kalkulation_bestellungen`, `kalkulation_bestellung_items`;
- **Keine Bestellfunktion in der Preisanfrage/Kalkulation:** Die Bestellungen / Preisvereinbarungen werden ausschließlich in den **Projektdetails** angelegt und verwaltet (siehe „Bestellungen / Preisvereinbarungen (Projektdetails)“); in der Preisanfrage gibt es weder „Bestellen“ noch eine Bestellliste. neue Spalten `kalkulationen.project_name`, `kalkulationen.service_name`, `kalkulationen.tender_date`, `materials.price`, `stock_items.price`, `addresses.phone2`, `addresses.mobile`, `addresses.fax`, `addresses.email2`, `addresses.website`, `lv_items.hours` (zur Verfügung stehende Stunden aus der Vorkalkulation), `users.pay_type` und `users.pay_amount` (Lohn/Gehalt, nur Admin).

**Jahresplanung in der Kalkulation (Plankostenrechnung, nur Administratoren)**

- **Zugriff:** Der Reiter **„Jahresplanung“** erscheint im Bereich Kalkulation nur für Administratoren (Mitarbeiter und Bauleiter sehen den Reiter nicht; die API `/api/kalkulation/jahresplanungen…` antwortet für sie mit `403`). Die Planung nutzt Lohn-/Gehaltsangaben, die ausschließlich für Administratoren bestimmt sind.
- **Planungen:** Mehrere Planungen parallel (Karten mit Bezeichnung, Planungszeitraum, Notiz, Anlegender/zuletzt bearbeitender Person und Kennzahlen). Eine Planung umfasst immer **12 volle Monate** ab dem gewählten Beginn (Monat/Jahr). Aktionen: **Öffnen**, **Variante** (identische Kopie), **Folgejahr** (Zeitraum +1 Jahr, Beschäftigungszeiträume der Mitarbeiter +1 Jahr, Vergütung wird in alle Monate des Folgejahres übernommen) und **Löschen**.
- **Basisdaten:** Bezeichnung, Notiz, Planungsbeginn, **Produktivwochen je Jahr** (Vorgabe für übernommene Mitarbeiter: Wochenstunden × Produktivwochen, z. B. 40 h × 42 = 1.680 Produktivstunden) und **Lohnnebenkosten (%)**, die auf die Lohn-/Gehaltskosten aufgeschlagen werden.
- **Lohn- und Gehaltskosten:** Über **„Mitarbeiter übernehmen“** werden aktive Mitarbeiter aus der Mitarbeiterverwaltung als Startwerte übernommen (Name, Lohn/Gehalt mit Betrag, Wochenstunden × Produktivwochen). Je Mitarbeiter editierbar: Vergütungsart **Lohn** (Stundenlohn) oder **Gehalt** (Monatsgehalt), Betrag, **Beschäftigt von/bis** (optional, auf den Planungszeitraum begrenzt), **Produktivstunden/Jahr** und **Verteilung auf Arbeitsbereiche** in % (Rest = Verwaltung, wird über die Umlage verteilt). Berechnung: Gehalt wird monatlich tageweise nach Beschäftigungszeitraum berechnet; Lohn = Produktivstunden/Jahr × Beschäftigungsanteil × Stundenlohn. Lohnnebenkosten werden anteilig aufgeschlagen. Zusätzlich zeigt eine **Monatstabelle** die Lohn-/Gehaltskosten je Mitarbeiter und Monat (ohne Lohnnebenkosten) inkl. Summen.
- **Gerätekosten:** Über **„Geräte übernehmen“** werden Geräte aus der Geräteverwaltung übernommen (Zeitwert €/h wird als variable Kosten je Stunde vorbelegt) oder eigene Zeilen angelegt. Je Zeile: Bezeichnung, Arbeitsbereich (oder Verwaltung), **Einsatzstunden/Jahr**, **Fixe Kosten/Jahr**, **Variable Kosten/Std.**; Gesamtkosten = Fixkosten + Stunden × variabler Satz.
- **Sonstige Einzelkosten:** Zeilen mit Kostenart (**Material**, **Pflanzen**, **Fremdleistungen**, **Sonstige Einzelkosten**), Bezeichnung, Arbeitsbereich (oder Verwaltung) und **Betrag/Jahr**.
- **Gemeinkosten:** Zeilen mit Art **AGK** (Allgemeine Geschäftskosten/Fixkosten, immer Umlage) oder **BGK** (Baustellengemeinkosten, wahlweise direkt je Arbeitsbereich oder allgemein) und **Betrag/Jahr**. Allgemeine BGK werden nach dem Anteil der Produktivstunden der Arbeitsbereiche verteilt.
- **Arbeitsbereiche & Umsatz:** Arbeitsbereiche aus dem Reiter **Arbeitsbereiche** hinzufügen/entfernen, **Umlage Verwaltung (%)** je Arbeitsbereich (Summe muss 100 % ergeben) und **Planumsatz/Jahr** je Arbeitsbereich.
- **Verwaltungskosten & Umlage:** Nicht zugeordnete Personalkosten (Rest-Prozentsatz), nicht zugeordnete Geräte- und Einzelkosten sowie die AGK-Zeilen bilden die **Verwaltungskosten** und werden im Verhältnis der Umlage-Prozentsätze auf die Arbeitsbereiche verteilt (dort als AGK). Ohne Arbeitsbereich zugeordnete Kosten gelten als Verwaltung.
- **Auswertung (live während der Bearbeitung, gespeichert mit „Jahresplanung speichern“):**
  - **Planungsübersicht** je Arbeitsbereich und gesamt: Produktive Stunden, Lohn/Gehalt, Geräte, Material, Pflanzen, Fremdleistungen, Sonstige Einzelkosten, Summe Einzelkosten (EKT), BGK, Herstellkosten (HK = EKT + BGK), AGK, Selbstkosten (SK = HK + AGK), Planumsatz, Deckungsbeitrag (DB = Umsatz − HK), Gewinn/Verlust (Umsatz − SK).
  - **Zuschlagssätze & Kennzahlen** je Arbeitsbereich: **BGK %** = BGK ÷ EKT, **AGK %** = AGK ÷ EKT, **WuG %** = Gewinn/Verlust ÷ EKT, **Fixkosten (AGK) in % vom Umsatz**, **Soll-DB/Std.** = AGK ÷ Produktivstunden, **Ziel-DB/Std.** = (AGK + geplanter Gewinn) ÷ Produktivstunden, **Umsatz/Std.**, **Einzelkosten/Std.** und **DB-Quote** = DB ÷ Umsatz.
  - **Kostenübersicht** (Gesamtunternehmen): Lohn/Gehalt inkl. Lohnnebenkosten, Geräte, sonstige Einzelkosten, BGK, AGK-Zeilen, Gesamtkosten sowie die enthaltenen Verwaltungskosten.
- **Berechnung/Migration:** Die Rechenlogik liegt gemeinsam für Server und Oberfläche in `shared/jahresplanungCalc.js`. Tabellen: `jahresplanungen`, `jahresplanung_bereiche`, `jahresplanung_mitarbeiter`, `jahresplanung_geraete`, `jahresplanung_einzelkosten`, `jahresplanung_gemeinkosten` (werden automatisch angelegt; Löschen einer Planung entfernt alle zugehörigen Daten). Beim Anlegen werden vorhandene Arbeitsbereiche mit gleichmäßiger Umlage (Summe 100 %) und Planumsatz 0 übernommen.

**Wetter auf der Projektseite**

- Auf der Projektseite steht oben – direkt unter den Projektdetails und vor der Zeitenliste – der Bereich
  **Wetter** mit drei Kennzahlen für **heute**: **Wetter** (Wetterlage mit Symbol und deutscher Bezeichnung, z. B.
  „Bedeckt“, „Leichter Regen“), **Temperatur** (aktuell, dazu Min/Max) und **Niederschlag** (Tagesmenge in mm und
  Regenwahrscheinlichkeit). Dazu: Standort (Ort aus der Baustellenadresse), Datum, Stand-Uhrzeit und Quelle
  („Open-Meteo“). Für Mitarbeiter ist der Bereich ebenfalls sichtbar. **Der Bereich Wetter ist nicht einklappbar**
  und zeigt die Kennzahlen immer vollständig an.
- **Automatische Daten:** Das Backend holt die Daten über `GET /api/projects/:id/weather` vom kostenlosen Wetterdienst
  **Open-Meteo** (ohne API-Schlüssel): Der Ort wird aus dem letzten Teil der **Baustellenadresse** (ohne PLZ, z. B.
  „31855 Aerzen“ → „Aerzen“) per Open-Meteo-Geocoding ermittelt und die Tagesprognose (aktueller Ort, Wetterlage,
  aktuelle Temperatur, Min/Max, Niederschlagssumme, Regenwahrscheinlichkeit) für `Europe/Berlin` abgerufen.
  Ist kein Ort ermittelbar, wird die Standardregion des Betriebs verwendet (Hameln, per `WEATHER_DEFAULT_NAME`,
  `WEATHER_DEFAULT_LAT`, `WEATHER_DEFAULT_LON` änderbar; Anzeige mit Zusatz „Standardregion“).
- **Tages-Cache:** Die Daten werden je Standort und Tag in der Tabelle `weather_cache` gespeichert und für
  **30 Minuten** (per `WEATHER_CACHE_MINUTES` änderbar) aus dem Cache geliefert, danach automatisch aktualisiert.
  Ist der Wetterdienst vorübergehend nicht erreichbar, wird der heutige Cache-Stand weiter angezeigt; gibt es noch
  keinen, meldet die Karte „Wetterdaten konnten nicht geladen werden“ mit „Erneut versuchen“. Das Projekt selbst
  bleibt unabhängig davon nutzbar.
- **Wetter für andere Tage (Bautagebuch-PDF):** Für den PDF-Export eines Bautagebuch-Tages liefert
  `getProjectWeatherForDate()` das Tageswetter aus demselben Tages-Cache; fehlt es, wird die Open-Meteo-Vorhersage für
  genau diesen Tag abgefragt (bis ca. 92 Tage zurück / 16 Tage voraus) und für ältere vergangene Tage das Open-Meteo-
  Archiv. Ist nichts verfügbar, enthält das PDF den Hinweis „Keine Wetterdaten für diesen Tag verfügbar.“

**Bautagebuch**

- Auf der Projektseite steht unter der Zeitenliste der Bereich **Bautagebuch**. Er gruppiert die **erfassten Zeiten
  aller Mitarbeiter** des Projekts tageweise (neueste zuerst; abgelehnte Zeiteinträge zählen nicht). Jeder Tag zeigt die
  erfassten Stunden, die bereits verteilten Stunden, offene bzw. überverteilte Stunden, Rapportstunden und die
  einzelnen Zeiteinträge der Mitarbeiter (Name, Stunden, Von–Bis).
- **Zeiten zuordnen:** Über **„Zeit zuordnen“** ordnet der Mitarbeiter die erfassten Stunden eines Tages zu:
  - **Vertragliche Arbeiten:** Auswahl einer Position aus dem Leistungsverzeichnis des Projekts (OZ, Kurztext
    und Titel werden angezeigt). Beim Zuordnen werden OZ und Kurztext als Momentaufnahme gespeichert; das Löschen
    einer LV-Position entfernt die Zuordnung nicht (`lv_item_id` wird `NULL`, OZ/Text bleiben erhalten).
  - **Vertragsarbeit ohne LV-Position:** Ist **kein Leistungsverzeichnis** hinterlegt (oder wählt man im Auswahlfeld
    „– ohne LV-Position (Tätigkeiten beschreiben) –“), bleibt die Zuordnung eine Vertragsarbeit (`kind = 'lv'`,
    `lv_item_id = NULL`); der Mitarbeiter beschreibt seine Tätigkeiten dann nur in **einem Feld** (Pflicht, max.
    2.000 Zeichen). Die Tabelle kennzeichnet solche Einträge als **„Vertragsarbeit“** mit der Beschreibung; PDFs
    (Bautagebuch/Rapport) zeigen die Beschreibung ebenfalls. Das Modal startet auch ohne LV mit „LV-Position
    (Vertragsarbeit)“.
  - **Nicht vertragliche Arbeit:** eigene Beschreibung der Arbeit (Pflicht, max. 2.000 Zeichen) und Zuordnung der
    Stunden – z. B. zusätzliche Arbeiten außerhalb des Vertrags.
  - **Rapportstunden:** Jede Zuordnung kann als Rapportstunde gekennzeichnet werden; die Rapportstunden werden je Tag
    und in der Gesamtübersicht ausgewiesen.
- **Verteilung auf den Tag:** Die Summe aller Zuordnungen eines Tages (projektweit, über alle Mitarbeiter) darf die
  erfassten Stunden des Tages nicht überschreiten. Das Modal zeigt an, wie viele Stunden noch verfügbar sind; das
  Backend lehnt zu große Werte mit `409` und einer deutschen Meldung ab („An diesem Tag sind nur noch … h offen“ bzw.
  „Alle erfassten Stunden dieses Tages sind bereits verteilt“). Beim Bearbeiten steht die eigene bisherige Zuordnung
  wieder zur Verfügung. Werden später Zeiteinträge gelöscht, kann ein Tag auch **überverteilt** sein – das wird rot
  angezeigt; die Zuordnung muss dann gekürzt oder gelöscht werden.
- **Status je Tag:** „Vollständig verteilt“ (grün, Summe = erfasste Stunden), „… h offen“ (gelb, Sammelbutton
  „Zeit zuordnen“), „… h überverteilt“ (rot, kein neuer Eintrag möglich) oder „Keine erfassten Stunden“ (grau, z. B.
  wenn nur noch Zuordnungen vorhanden sind). Zuordnungen lassen sich jederzeit über das Stift-/Papierkorb-Symbol
  bearbeiten oder löschen; das Löschen gibt die Stunden wieder frei.
- **Eintragungen je Tag:** Zu jedem Tag können **Behinderungen / Bedenken**, **Anordnungen durch den Auftraggeber** und
  **Bemerkungen** als Freitext beschrieben werden (je max. 5.000 Zeichen, Zeilenumbrüche erlaubt). Die Eingabe
  erfolgt direkt unter den Zuordnungen als **Inline-Formular** mit drei Textfeldern (Layout und Platzhalter wie in
  der früheren Mobilansicht: „z. B. Regen, Lieferverzug, Zufahrt blockiert“, „z. B. zusätzliche Pflanzfläche“,
  „z. B. Besprechung mit Bauherr“), „Zuletzt gespeichert“-Hinweis und Button **„Eintragungen speichern“** – kein
  separates Fenster mehr. Alle Rollen (auch Mitarbeiter) dürfen die Eintragungen erfassen und ändern. Gespeichert
  wird je Projekt und Tag in der Tabelle `bautagebuch_notes` (mit Person und Zeitpunkt der letzten Änderung); die
  Eintragungen erscheinen in der Tageskarte und im Bautagebuch-PDF. Bei genehmigten Tagen sind die Felder gesperrt
  und die Eintragungen werden nur lesend angezeigt.
- **Prüfung & Genehmigung je Tag:** Jeder Tag hat einen Prüfstatus – **Ungeprüft** (offen), **Genehmigt** oder
  **Abgelehnt** (Badge im Tageskopf). **Nur Admin und Bauleiter** können einen Tag über **„Genehmigen“** (mit
  Bestätigungsdialog; Hinweis, falls noch Stunden offen sind) genehmigen, über **„Ablehnen“** mit optionaler
  Begründung ablehnen oder über **„Genehmigung zurücknehmen“** bzw. **„Zurücksetzen“** wieder auf ungeprüft setzen.
  Mitarbeiter sehen den Status und Vermerk nur. Im Tagesbereich unter den Eintragungen steht „Prüfung & Genehmigung“
  mit Person, Zeitpunkt und Vermerk/Begründung.
  - **Gesperrte Tage:** Ist ein Tag **genehmigt**, sind seine Zuordnungen und Eintragungen gesperrt (die Oberfläche
    blendet „Zeit zuordnen“, Bearbeiten/Löschen und die Eingabefelder für Eintragungen aus; die API lehnt Änderungen mit `409` ab:
    „Dieser Bautagebuch-Tag ist genehmigt und gesperrt. Bitte zuerst die Genehmigung zurücknehmen.“). Erst nach dem
    Zurücknehmen der Genehmigung ist der Tag wieder bearbeitbar.
  - **Abgelehnte Tage** bleiben bearbeitbar; sobald Zuordnungen oder Eintragungen geändert werden, gilt der Tag
    automatisch wieder als **ungeprüft**.
  - **Änderungen an den erfassten Zeiten** (Anlegen, Ändern, Löschen oder Ablehnen eines Zeiteintrags in der
    Zeiterfassung) setzen eine vorhandene Prüfung/Genehmigung für den betroffenen Projekt-Tag zurück.
  - Gespeichert in der Tabelle `bautagebuch_reviews` (Projekt + Tag, Status, Vermerk, Person, Zeitpunkt).
  - **Bautagebuch-PDF nur nach Genehmigung:** Der Button **„Bautagebuch-PDF“** erscheint am Tag erst, wenn dieser
    **genehmigt** ist (bei „Ungeprüft“ oder „Abgelehnt“ ist er ausgeblendet). Auch die API gibt das PDF nur für
    genehmigte Tage aus – sonst `409` mit „Das Bautagebuch-PDF kann erst ausgegeben werden, wenn der Tag genehmigt
    ist.“ Nach dem Zurücknehmen der Genehmigung verschwindet der Button wieder. Das PDF selbst enthält keine
    Prüf-/Genehmigungsangaben im Kopf (nur „Erstellt von“).
- **Rechte:** Alle angemeldeten Rollen (auch Mitarbeiter) können Zuordnungen erfassen, bearbeiten und löschen; die
  Preise des Leistungsverzeichnisses sind dafür nicht nötig und bleiben für Mitarbeiter ausgeblendet. Die
  Projekt-Zeitenliste (`GET /api/time-entries?project_id=…`) ist nur für Admin/Bauleiter sichtbar; Mitarbeiter bekommen
  sie in den Projektdetails nicht angezeigt und die API antwortet mit `403`. In der eigenen Zeiterfassung ohne
  Projektfilter (`from`/`to`) sehen Mitarbeiter weiterhin nur die eigenen Einträge.
- **Kennzahlen:** Die Karte fasst zusammen: Tage, erfasste Stunden, verteilte Stunden, offene/überverteilte Stunden und
  Rapportstunden. Die LV-Zuordnungen werden aus dem Leistungsverzeichnis (Baumstruktur) vorgeschlagen, solange
  mindestens eine Position existiert; ohne LV-Positionen startet das Modal mit "Vertragliche Arbeiten" und
  einem Feld für die Tätigkeiten. „Nicht vertragliche Arbeit“ bleibt für Arbeiten außerhalb des Vertrags wählbar.

**Rapport-Kennzeichnung & Rapport-PDF**

- **Spalte „Rapport“ in der Materialliste und Geräteliste:** Jede Materialposition und jede Gerätezuordnung auf der
  Projektseite hat einen Schalter **Rapport** (orange = Rapportleistung). Alle angemeldeten Rollen (auch Mitarbeiter)
  können die Kennzeichnung setzen oder aufheben – die übrigen Felder bleiben unverändert und für Mitarbeiter weiterhin
  schreibgeschützt. Die Kartenüberschrift zeigt zusätzlich „· davon … Rapport“; die Kennzeichnung wird in der
  Datenbank gespeichert (`materials.rapport`, `project_devices.rapport`) und bleibt beim Bearbeiten der übrigen Felder
  erhalten. Neue Materialien/Gerätezuordnungen starten mit „kein Rapport“.
- **Export „Rapport-PDF“ – ein Tagesrapport je Tag:** Die Schaltfläche **„Rapport-PDF“** erscheint an einem Tag im
  Bautagebuch **nur dann**, wenn es an diesem Tag Rapportdaten gibt – also Rapportstunden (Rapport-Zuordnung), am Tag
  verbuchtes Rapport-Material („Verbucht am“ = Tag) oder am Tag verbuchte Rapport-Geräte (`booked_on` = Tag). Sie
  exportiert **nur diesen Tag** (`GET /api/projects/:id/rapport-pdf?date=YYYY-MM-DD`); einen Sammel-Export über alle
  Tage gibt es in der Oberfläche nicht. Dateiname: `Rapportarbeiten_<Projektnummer>.pdf`. Jede Tages-Seite enthält:
  1. **Tageskopf & Tageskennzahlen:** Projektnummer/-name, Auftraggeber, Baustellenadresse und Ersteller:in,
     groß das Tagesdatum (z. B. „Sonntag, 20. Dezember 2026“) sowie drei Kennzahlen für diesen Tag – Rapportstunden,
     Rapport-Material, Rapport-Geräte (inkl. Einsatzzeit).
  2. **Rapportstunden:** die als Rapportstunden gekennzeichneten Zuordnungen **dieses Tages** mit Datum, Art
     (LV-Position / Nicht vertraglich), Position bzw. Beschreibung, Mitarbeiter:in und Stunden, mit
     **Summe Rapportstunden** des Tages.
  3. **Material:** die mit „Verbucht am“ an diesem Tag verbuchten Materialpositionen mit Rapport-Kennzeichnung – Pos.,
     Bezeichnung (Notiz als Unterzeile), Menge, Einheit, Art (Vom Lager / Zum Lager / Lieferant) und Verbucht am.
  4. **Geräte:** die mit „Verbucht am“ an diesem Tag verbuchten Gerätezuordnungen mit Rapport-Kennzeichnung – Pos.,
     Gerät, Art (Gerät/Kleingerät), Verbucht am, Einsatzzeit und Notiz, mit **Summe Einsatzzeit** des Tages.
  Die Abschnitte „Rapportstunden“, „Material“ und „Geräte“ stehen ohne Unterüberschrift da.
  Für ein `?date=` ohne Daten entsteht ein Tagesblatt mit Datum und Hinweisen (z. B. „Keine Rapportstunden an diesem
  Tag.“); die API liefert ohne `date` weiterhin alle Tage als je eigene Seite (Übersichtsseite mit allgemeinen
  Hinweisen, wenn es gar keine Rapportdaten gibt). Am Ende jedes Tagesblatts stehen die Unterschriftenfelder
  **Ort, Datum**, **Auftraggeber** und **Auftragnehmer** (ohne „Stand“-Zeile oben rechts). Preise und Geräte-Zeitwerte
  enthält das PDF nicht. Tabellen laufen bei vielen Einträgen eines Tages über mehrere Seiten mit wiederholter
  Kopfzeile; die Fußzeile zeigt „Seite X von Y“.
- **Export „Bautagebuch-PDF“ je Tag (nur genehmigte Tage):** Jeder **genehmigte** Tag im Bautagebuch hat die
  Schaltfläche **„Bautagebuch-PDF“** (`GET /api/projects/:id/bautagebuch-pdf?date=YYYY-MM-DD`, Datei
  `Bautagebuch_<Projektnummer>_<Datum>.pdf`); bei „Ungeprüft“ oder „Abgelehnt“ ist der Button ausgeblendet und die
  API antwortet mit `409` („Das Bautagebuch-PDF kann erst ausgegeben werden, wenn der Tag genehmigt ist.“). Das
  Tagesblatt enthält:
  1. **Kopf & Tageskennzahlen:** Projekt, Auftraggeber, Baustellenadresse, Ersteller:in, Tagesdatum (ohne
     „Stand“-Zeile oben rechts und ohne Prüf-/Genehmigungsangaben); Kennzahlen zu erfassten Stunden
     (Einträge/Mitarbeiter), Material (Anzahl, davon Rapport) und Geräten (Anzahl, Einsatzzeit) – kein Feld „Verteilt“.
  2. **Wetter:** Wetterlage, Temperatur (Min/Max) und Niederschlag (mm, Regenwahrscheinlichkeit) für den Tag und den
     Projektstandort (Quelle Open-Meteo). Das Backend nutzt den Tages-Cache, sonst die Open-Meteo-Vorhersage für den
     Tag (bis ca. 92 Tage zurück / 16 Tage voraus) bzw. bei älteren vergangenen Tagen das Open-Meteo-Archiv; ist nichts
     verfügbar (z. B. weit in der Zukunft oder ohne Netz), steht dort „Keine Wetterdaten für diesen Tag verfügbar.“
     Das Projekt bleibt unabhängig davon exportierbar.
  3. **Mitarbeiter:** alle erfassten Zeiteinträge des Tages (ohne abgelehnte) mit Mitarbeiter:in, Von–Bis,
     Pause, Stunden, Tätigkeit und Notiz + **Summe erfasste Stunden**.
  4. **Ausgeführte Arbeiten:** alle Bautagebuch-Zuordnungen des Tages (LV-Position mit OZ/Kurztext oder nicht
     vertragliche Arbeit), erfasst von, Stunden und Rapport-Kennzeichnung („Ja“/„–“) + **Summe verteilte Stunden**
     mit Status (vollständig verteilt / offen / überverteilt).
  5. **Material:** alle Materialpositionen, deren „Verbucht am“ auf diesen Tag fällt (auch ohne Rapport), mit Menge,
     Einheit, Art, Rapport-Kennzeichnung und Notiz.
  6. **Maschineneinsatz:** alle Gerätezuordnungen, deren „Verbucht am“ (`booked_on`) auf diesen Tag fällt (auch ohne
     Rapport), mit Art (Gerät/Kleingerät), Einsatzzeit, Rapport-Kennzeichnung und Notiz + **Summe Einsatzzeit**.
  7. **Behinderungen, Anordnungen & Bemerkungen:** die Eintragungen des Tages – **Behinderungen / Bedenken**,
     **Anordnungen durch den Auftraggeber** und **Bemerkungen** (mehrzeilig, leer = „–“).
  Leere Bereiche zeigen einen Hinweis (z. B. „Keine erfassten Arbeitszeiten an diesem Tag.“). Die Abschnitte
  „Mitarbeiter“, „Ausgeführte Arbeiten“, „Material“ und „Maschineneinsatz“ stehen ohne Unterüberschrift da. Am Ende des Dokuments
  stehen die Unterschriftenfelder **Ort, Datum**, **Auftraggeber** und **Auftragnehmer** (auf einer neuen Seite, wenn
  der Platz nicht reicht). Auch hier: keine Preise oder Geräte-Zeitwerte, mehrseitige Tabellen mit wiederholtem Kopf
  und Seitenzahlen „Seite X von Y“.
- **Einklappbare Bereiche & Bautagebuch-Tage:** Zeitenliste (nur Admin/Bauleiter), Bautagebuch, Materialliste, Geräteliste,
  Bestellungen / Preisvereinbarungen, die Bauakte (mit den Kategorien Lieferscheine, Bilder, Aufmaße, Pläne und
  Dateien, Schriftverkehr und Dokumentation) sowie das Leistungsverzeichnis lassen sich über den Pfeil links im Kartenkopf
  ein- und ausklappen; die Zusammenfassung (z. B. „3 Materialpositionen · davon 2 Rapport“) und die
  Aktionsschaltflächen bleiben sichtbar. **Beim Aufrufen der Projektseite sind alle diese Bereiche eingeklappt**; der
  aufgeklappte Zustand gilt nur für die aktuelle Ansicht und wird nicht im Browser gespeichert. Der Bereich **Wetter**
  ist **nicht einklappbar** und immer vollständig sichtbar. Innerhalb des Bautagebuchs ist außerdem **jeder Tag** über
  den Pfeil links neben dem Datum ein- und ausklappbar; im eingeklappten Zustand bleiben Datum, Status-Badge sowie die
  Schaltflächen „Bautagebuch-PDF“, „Rapport-PDF“ und „Zeit zuordnen“ sichtbar. Der Zustand der Bautagebuch-Tage wird
  je Projekt und Tag im Browser gespeichert (`localStorage`, `gm-bt-day-<Projekt-ID>-<Datum>`).

---

## Technik

- **Frontend:** React 19, Vite 8, React Router 7, lucide-react, eigenes CSS-Designsystem (kein UI-Framework)
- **Backend:** Node.js, Express 5, `pg`, JWT (`jsonwebtoken`), `bcryptjs`, `cookie-parser`, `pdfkit` (alle PDF-Dokumente), `fast-xml-parser` (GAEB-DA-XML), `iconv-lite` (Zeichensatz alter GAEB-Textdateien)
- **Datenbank:** PostgreSQL (eigene Datenbank `galamanager`)
- **Dev-Server:** Vite auf Port `5173` mit Proxy `/api` → `http://localhost:4000`

### PDF-Briefpapier

Alle mit `pdfkit` erzeugten PDF-Dokumente in Galamanager nutzen das gemeinsame Erscheinungsbild des Briefpapiers
(Variante 02 · Blattwerk). Die Zeichenfunktionen, Farben, Schriften und das Seitenraster liegen zentral in
`server/src/briefpapier.js`; die Assets liegen unter `server/src/assets/briefpapier-kopf.jpg`, `abel-logo-weiss.png`
und `server/src/assets/fonts/` (Manrope und Source Sans 3 inkl. Lizenztexte).

- **Seite 1:** Foto-Kopf (54 mm) mit weißem Logo, Kontaktdaten und grünem Abschlussstreifen.
- **Folgeseiten:** kompakter Kopf mit grünem Logo, Dokumenttitel und Metadaten (bei mehrseitigen Dokumenten).
- **Briefdokumente mit vollständiger Fußzeile** (Kontakt, Steuer inkl. Amtsgericht Schwetzingen, Bankverbindung inkl. BIC;
  bei mehr als einer Seite zusätzlich „Seite X von Y“): Kostenvoranschlag, Angebot, Auftragsbestätigung, Preisanfrage sowie
  Bestellung / Preisvereinbarung. Inhalte beginnen auf Seite 1 unter dem Kopf bei ca. 63 mm, auf Folgeseiten bei ca. 38 mm;
  die Brief-Fußzeile sitzt bei 266 mm.
- **Formulare und interne Dokumente ohne Kontakt-/Steuer-/Bank-Fußzeile** (nur Dokumentinfo und Seitenzahl): Lieferschein,
  Rapportarbeiten, Bautagebuch, Zeitvorgabeliste und Bedarfsliste. Sie nutzen denselben Briefpapier-Kopf, aber eine schmale
  Dokument-Fußzeile bei 806 pt.
- **Unverändert:** die amtlichen EFB-Formblätter 221/223 (weiterhin ohne Firmenlogo, siehe unten).
- **Einheitliche Tabellen:** Alle Tabellen in den PDFs (Kostenvoranschlag, Angebot, Auftragsbestätigung, Preisanfrage,
  Preisspiegel, Bestellung, Lieferschein, Zeitvorgabeliste, Bedarfsliste, Rapportarbeiten, Bautagebuch) nutzen
  **Source Sans 3 mit 10 pt** für die Inhalte (Kopfzeilen Manrope 7 pt), einheitliche Schnitte (Haupttexte halbfett/fett,
  Zahlen Medium, Positionsnummern grau und linksbündig) und engen Zeilenabstand. Gliederungstitel (Los/Titel/Untertitel)
  stehen ohne Farbhintergrund in 10 pt mit der Ordnungszahl in der Spalte **POS.** und der Bezeichnung in **BEZEICHNUNG**.
- **Gespeicherte Lieferscheine:** Bereits in `delivery_notes.data` abgelegte PDFs werden nicht automatisch überschrieben;
  sie zeigen den Stand zum Zeitpunkt ihrer Erstellung. Neue Lieferscheine und der Fallback für ältere Datensätze ohne Datei
  verwenden das neue Briefpapier.

### Projektstruktur

```
Galamanager/
├─ src/                      Frontend
│  ├─ components/            Layout, Toast, UI-Bausteine (Modal, Badges, Avatar …)
│  ├─ context/AuthContext    AuthProvider (Login-Status & Rollen-Helfer)
│  ├─ hooks/                 useAuth, useToast (Context + Hooks, getrennt von den Providern)
│  ├─ lib/                   API-Wrapper, Formatierungs-/Datumshelfer, vacation.js (Urlaubskonto/Übertrag), devices.js (Geräteart/Zeitwert)
│  ├─ pages/                 Login, Dashboard, Projects, ProjectDetail, Materials, Addresses, Devices, Employees, TimeTracking, Planning, Kalkulation, LexwareOffice
│  ├─ App.jsx                Routen & Zugriffsschutz
│  ├─ main.jsx               Einstiegspunkt
│  └─ styles.css             komplettes Designsystem
├─ server/                   Backend
│  ├─ src/
│  │  ├─ db.js               Schema, Seed-Daten, Datumshelfer
│  │  ├─ auth.js             JWT-Cookie, requireAuth / requireRole
│  │  ├─ utils.js            Validierung & Stundenberechnung
│  │  ├─ weather.js          Tageswetter (Open-Meteo) inkl. Tages-Cache
│  │  ├─ gaeb.js             GAEB-Parser (DA XML, GAEB 90, GAEB 2000): Kopf, Hierarchie, Positionen, Arten, Preise
│  │  ├─ rapportPdf.js       Rapportarbeiten-PDF (Tagesrapport: Rapportstunden, Rapport-Material, Rapport-Geräte)
│  │  ├─ briefpapier.js       Gemeinsames Briefpapier-Layout (Kopf, Fußzeile, Farben, Schriften) für alle PDFs
│  │  ├─ bautagebuchPdf.js   Bautagebuch-PDF je Tag (Wetter, Mitarbeiter mit Zeiten & Arbeiten, Material, Geräte)
│  │  ├─ lexware.js          Lexware-Office-Public-API (Verbindung, Kontakte, LV-Rechnungsentwurf)
│  │  ├─ routes/             auth, users, projects, time, planning (inkl. Kolonnen), absences, materials, stockItems, addresses, devices, projectDevices, lv, deliveryNotes, bautagebuch, projectFiles, kalkulation, jahresplanung, dashboard, lexware
│  │  └─ index.js            Express-App (Port 4000)
│  ├─ .env                   lokale Konfiguration (nicht im Git)
│  └─ .env.example           Vorlage
├─ Dockerfile                Multi-Stage-Build (Frontend + Backend)
├─ docker-compose.yml        Stack für Docker / Portainer
├─ .dockerignore
├─ vite.config.js
└─ package.json
```

---

## Einrichtung & Start

Voraussetzungen: Node.js ≥ 20, npm und eine erreichbare PostgreSQL-Datenbank.

```powershell
# 1. Abhängigkeiten installieren (Frontend + Backend)
npm install
npm --prefix server install

# 2. Backend konfigurieren
#    server/.env anlegen (siehe server/.env.example) – oder vorhandene .env nutzen:
#    DATABASE_URL=postgresql://BENUTZER:PASSWORT@HOST:PORT/galamanager
#    PORT=4000
#    JWT_SECRET=...
#    NODE_ENV=development

# 3. Entwicklung starten (API + Vite gemeinsam)
npm run dev
```

- Frontend: <http://localhost:5173>
- API: <http://localhost:4000/api/health>

Beim ersten Start legt das Backend Tabellen an (`CREATE TABLE IF NOT EXISTS`) und befüllt eine leere
Datenbank automatisch mit Demo-Daten (5 Mitarbeiter, 5 Projekte, Zeiteinträge der letzten Wochen,
Einsatzplanung für diese und nächste Woche, bundesweite Feiertage für Vorjahr, aktuelles und Folgejahr sowie
Beispiel-Leistungsverzeichnisse, Materiallisten und Lagermaterial (Demo-Bestand) für die ersten Projekte).

### Produktionsbetrieb (lokal)

```powershell
npm run build      # baut das Frontend nach dist/
npm start          # startet nur das Backend; liefert dist/ unter http://localhost:4000 aus
```

---

## Docker & Portainer

Die App lässt sich als Container betreiben. Mitgeliefert sind `Dockerfile` (Multi-Stage: Frontend-Build +
Express-Server), `.dockerignore` und `docker-compose.yml`.

Der Container baut das Frontend, liefert es zusammen mit der API auf Port `4000` aus und verbindet sich mit der
bestehenden PostgreSQL-Datenbank (Tabellen werden bei Bedarf angelegt, vorhandene Daten bleiben erhalten).

| Variable | Pflicht | Bedeutung |
| --- | --- | --- |
| `JWT_SECRET` | ja | langer, zufälliger Schlüssel für die Anmelde-Cookies (ohne ihn startet der Container im Produktionsmodus nicht) |
| `DATABASE_URL` | nein | Standard: `postgresql://paperless:paperless@192.168.2.115:4900/galamanager`; alternativ `…@host.docker.internal:4900/galamanager` |
| `COOKIE_SECURE` | nein | Standard `false` (Login über HTTP erlaubt). Bei HTTPS-Reverse-Proxy auf `true` setzen |
| `APP_PORT` | nein | Host-Port, Standard `8080` |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | nein | SMTP-Zugangsdaten für den E-Mail-Versand von Preisanfragen (Anhänge: Preisanfrage-PDF und GAEB-Datei `.x83`). Ohne `SMTP_HOST` ist der Serverversand deaktiviert; die Oberfläche lädt dann je Lieferant einen `.eml`-Entwurf mit PDF- und GAEB-Anhang zum Öffnen im E-Mail-Programm herunter |
| `LEXWARE_API_KEY` / `LEXWARE_BASE_URL` | nein | Fallback für die Lexware-Office-Verbindung. Der API-Schlüssel kann komfortabler in der Oberfläche unter **Lexware Office** hinterlegt werden (`accounting_settings`); Basis-URL Standard `https://api.lexware.io` |

### Variante A – Portainer-Stack aus Git (empfohlen)

1. Projekt in ein Git-Repository legen (GitHub/Gitea/GitLab), das der Docker-Host erreichen kann.
2. Portainer → **Stacks → Add stack → Repository**: Repo-URL, Branch und Compose-Pfad `docker-compose.yml` angeben
   (bei privatem Repo Git-Zugangsdaten hinterlegen).
3. Unter **Environment variables** setzen: `JWT_SECRET` (z. B. mit `openssl rand -hex 32` erzeugen), optional
   `APP_PORT`, `DATABASE_URL`, `COOKIE_SECURE`.
4. **Deploy the stack** – Portainer baut das Image aus dem Dockerfile und startet den Container.
5. App öffnen: `http://192.168.2.115:8080` (bzw. gewählter `APP_PORT`).

**Auto-Update aus Git:** Beim Stack unter *GitOps updates* die Option **Auto update** aktivieren, Mechanismus
**Polling** wählen und z. B. `5m` als Intervall setzen. Portainer vergleicht dann regelmäßig den letzten Commit auf
`main` mit dem deployten Stand und baut/startet den Stack bei Änderungen automatisch neu. Ein Push auf `main` genügt
also – „Pull and redeploy“ muss nicht mehr von Hand geklickt werden. Alternativ lässt sich ein Webhook einrichten,
den das Git-Repository bei jedem Push aufruft.

Wichtig für selbst gebaute Images: Portainer führt beim Auto-Update zuerst ein `docker compose pull` aus. Damit das
lokal gebaute Image `galamanager:latest` dabei nicht aus einer Registry gezogen werden soll, steht im Compose-File
`pull_policy: never` – sonst bricht das Update mit „pull access denied for galamanager“ ab.

### Variante B – Projekt auf dem Docker-Host

Ordner auf den Host kopieren (z. B. `/opt/galamanager`) und dort starten:

```bash
JWT_SECRET=... docker compose up -d --build
```

### Variante C – Image aus einer Registry

Image bauen und pushen (`docker build -t registry.example/galamanager:latest .` …) und in Portainer einen Stack
mit `image: registry.example/galamanager:latest` anlegen (ohne `build`).

> Ein Stack aus dem Portainer-**Web-Editor** kann nicht bauen (`build: .` braucht den Quellcode) – dafür Variante A,
> B oder C nutzen.

**Datenbank-Erreichbarkeit:** Der Container erreicht die bestehende DB über `192.168.2.115:4900`. Falls das aus dem
Container nicht klappt, in `DATABASE_URL` `host.docker.internal:4900` verwenden (im Compose bereits per
`extra_hosts` gemappt). Die Datenbank `galamanager` muss existieren.

### OpenCode im Container (optional)

OpenCode veröffentlicht ein eigenes Image: `ghcr.io/anomalyco/opencode:<version>` (Entrypoint ist `opencode`).
Der Container startet den Server im Vordergrund (`serve`); die Web-Oberfläche ist passwortgeschützt unter
`http://<host>:4096` erreichbar, alternativ verbindet man die lokale CLI per `opencode --server http://<host>:4096`.

Beispiel-Stack für Portainer (Stacks → Add stack → Web editor):

```yaml
services:
  opencode:
    image: ghcr.io/anomalyco/opencode:2.6.7
    container_name: opencode
    restart: unless-stopped
    command: ["serve", "--hostname", "0.0.0.0", "--port", "4096"]
    ports:
      - "4096:4096"
    environment:
      OPENCODE_PASSWORD: ${OPENCODE_PASSWORD}
      ANTHROPIC_API_KEY: ${ANTHROPIC_API_KEY}   # Key des genutzten Providers
    volumes:
      - opencode-data:/root/.local/share/opencode
      - opencode-config:/root/.config/opencode
      - ${WORKSPACE_PATH:-/opt/galamanager}:/workspace
    working_dir: /workspace
volumes:
  opencode-data:
  opencode-config:
```

- `OPENCODE_PASSWORD`: festes Passwort für Web-Oberfläche/API (sonst wird bei jedem Start ein neues erzeugt).
- API-Key des Providers als Umgebungsvariable (z. B. `ANTHROPIC_API_KEY`; andere Provider laut OpenCode-Doku).
- `WORKSPACE_PATH`: Pfad zum Projekt auf dem Docker-Host (z. B. `/opt/galamanager`), damit OpenCode daran arbeiten kann.
- Die Volumes `opencode-data` und `opencode-config` bewahren Sitzungen und Konfiguration über Neustarts hinweg.
- Sicherheit: Port `4096` nicht direkt ins Internet stellen; für Fernzugriff einen Reverse Proxy mit HTTPS nutzen.

---

## Demo-Zugänge

| Rolle | E-Mail | Passwort |
| --- | --- | --- |
| Admin (Sebastian Abel) | `admin@galamanager.de` | `Admin123!` |
| Bauleiter (Lena Hoffmann) | `bauleiter@galamanager.de` | `Bauleiter123!` |
| Mitarbeiter (Max Schulz) | `mitarbeiter@galamanager.de` | `Mitarbeiter123!` |
| Mitarbeiterin (Anna Weber) | `anna@galamanager.de` | `Mitarbeiter123!` |
| Mitarbeiter (Jonas Klein) | `jonas@galamanager.de` | `Mitarbeiter123!` |

Auf der Login-Seite lassen sich die drei Hauptrollen per Klick vorausfüllen.

> **Hinweis:** Die Demo-Zugänge sind nur für Entwicklung/Demo gedacht. Vor einem echten Einsatz
> `JWT_SECRET` ändern, Passwörter anpassen und die Demo-Daten entfernen.

---

## Skripte

| Befehl | Beschreibung |
| --- | --- |
| `npm run dev` | API (Port 4000, `node --watch`) und Vite (Port 5173) parallel |
| `npm run dev:web` | nur Frontend |
| `npm run dev:server` | nur Backend |
| `npm run build` | Produktions-Build nach `dist/` |
| `npm start` | Backend starten (liefert `dist/` mit aus, falls vorhanden) |
| `npm run lint` | Oxlint über das Projekt |
| `npm --prefix server run db:test` | Verbindungstest zur Datenbank |

---

## API-Überblick

Alle Endpunkte unter `/api`, Authentifizierung per Cookie `gm_token`.

| Methode & Pfad | Zweck | Berechtigung |
| --- | --- | --- |
| `POST /auth/login` | Anmelden `{ email, password }` | öffentlich |
| `POST /auth/logout` | Abmelden | angemeldet |
| `GET /auth/me` | Aktueller Benutzer | angemeldet |
| `PUT /auth/password` | Passwort ändern `{ current_password, new_password }` | angemeldet |
| `GET /users` | Teamliste inkl. `address_id` und verknüpfter Adresse (`address_name`, `address_contact_name`, `address_street`, `address_zip`, `address_city`, `address_phone`, `address_mobile`, `address_email`); `pay_type`/`pay_amount` (Lohn/Gehalt) nur für Admin, für Bauleiter nicht enthalten | Admin, Bauleiter |
| `POST/PUT/DELETE /users[/:id]` | Mitarbeiter verwalten `{ …, entry_date, exit_date, phone, address_id?: number \| null, pay_type?: 'lohn' \| 'gehalt' \| null, pay_amount?: number \| null }`; `address_id` verknüpft eine Adresse der Art `mitarbeiter` (andere/fehlende Adresse → `400`; fehlendes Feld bei `PUT` behält den bisherigen Wert); `pay_type` und `pay_amount` nur gemeinsam (Betrag > 0) oder beide leer; fehlende Pay-Felder bei `PUT` behalten den bisherigen Wert | Admin |
| `PUT /users/:id/weekly-hours` | Sollarbeitszeit setzen `{ weekly_hours }` | Admin, Bauleiter |
| `PUT /users/:id/vacation-days` | Urlaubstage pro Jahr setzen `{ vacation_days }` | Admin, Bauleiter |
| `GET /projects` | Projekte inkl. gebuchter Stunden | angemeldet |
| `POST/PUT/DELETE /projects[/:id]` | Projekte verwalten | Admin, Bauleiter |
| `GET /projects/:id/weather` | Tageswetter für den Projektstandort (Open-Meteo; `{ weather: { date, location, weather_code, weather_label, temperature, temperature_min, temperature_max, precipitation, precipitation_probability, source, fetched_at, cached, … } }`) | angemeldet |
| `GET /projects/:id/cockpit` | Baustellen-Cockpit: `{ project, lv: { position_count, net_total, hours_planned }, kalkulation (null oder { id, kalkulation_number, title, status, method, net_total, lohn_hours }), hours: { planned, actual_contract, actual_positions, actual_noncontract, actual_total, unassigned_contract, remaining, over, percent }, positions: [{ id, position_no, short_text, description, quantity, unit, hours_planned, hours_actual, hours_remaining, hours_over, percent, status: 'open'\|'active'\|'over'\|'extra'\|'none' }], position_summary: { total, with_plan, open, active, over, extra, over_hours }, costs (null oder { method, base_total, bgk_total, agk_total, wug_total, herstellkosten_total, selbstkosten_total, net_total, categories: [{ category, label, plan_base, plan_surcharge, plan_net, actual_cost }], planned_device_hours, actual_device_hours }), result (null oder { method, revenue, herstellkosten, selbstkosten, is_deckungsbeitrag, db, db_pct, db_per_hour, fixkosten_pct, fixkosten, ergebnis, baustellenstunden, soll_db_std, ziel_db_std, soll_db_ergebnis, ziel_db_ergebnis, soll_db_stunden, ziel_db_stunden, lohn_mehrkosten, prognose_db, prognose_db_pct, prognose_ergebnis }), actual: { lohn: { hours, rate, cost }, material: { count, priced_count, cost }, geraet: { count, priced_count, hours, cost }, employees: [{ id, name, color, entry_count, hours }], employees_total } }` – Soll-Stunden aus LV/Vorkalkulation, Ist-Stunden aus Bautagebuch-Zuordnungen (`kind='lv'`), Ist-Kosten aus Bautagebuch, Materialpreisen und Gerätestundensätzen | Admin, Bauleiter (Mitarbeiter `403`) |
| `GET /projects/:id/zeitvorgabe-pdf` | Zeitvorgabeliste als PDF (`application/pdf`, `attachment`, Datei `Zeitvorgabeliste_<Projektnummer>.pdf`): LV-Positionen mit Zeitansatz je Einheit und Soll-Stunden, Lohnansatz-Bestandteile, Titel- und Gesamtsummen; funktioniert auch ohne verknüpfte Vorkalkulation | Admin, Bauleiter (Mitarbeiter `403`) |
| `GET /projects/:id/bedarfsliste-pdf` | Bedarfsliste als PDF (`application/pdf`, `attachment`, Datei `Bedarfsliste_<Projektnummer>.pdf`): aggregierte Bestandteile (ohne Lohn) der verknüpften Vorkalkulation × LV-Menge nach Material, Pflanzen, Geräte, Fremdleistungen, Entsorgung, Sonstiges inkl. verwendeter LV-Positionen; ohne verknüpfte Vorkalkulation `409` mit Meldung | Admin, Bauleiter (Mitarbeiter `403`) |
| `GET /projects/:id/bestellungen` | Bestellungen/Preisvereinbarungen des Projekts mit Positionen (`bestellungen`) + bestellbare Lieferantenangebote aus den Preisanfragen der verknüpften Vorkalkulationen (`quellen: [{ kalkulation_id, kalkulation_number, preisanfrage_id, preisanfrage_title, supplier_id, supplier_name, contact_name, email, street, zip, city, item_count, net_total, items: [{ position_id, position_no, short_text, description, quantity, unit, unit_price, total_price }] }]`) | Admin, Bauleiter (Mitarbeiter `403`) |
| `POST /projects/:id/bestellungen` | Bestellung / Preisvereinbarung aus den Angebotspreisen einer Preisanfrage anlegen `{ preisanfrage_id, supplier_id, note?, order_date? }` (Nummer `BE-<Jahr>-<NNN>`, Momentaufnahme inkl. Lieferantenanschrift; ohne Angebotspreise für dieses Projekt `400`) → `201 { bestellung }` inkl. `items` | Admin, Bauleiter (Mitarbeiter `403`) |
| `PUT /projects/:id/bestellungen/:bestellungId/status` | Status setzen `{ status: 'bestellt' \| 'storniert' }` → `{ bestellung }` | Admin, Bauleiter (Mitarbeiter `403`) |
| `DELETE /projects/:id/bestellungen/:bestellungId` | Bestellung löschen (Verknüpfung an Lieferscheinen wird `null`) | Admin, Bauleiter (Mitarbeiter `403`) |
| `GET /projects/:id/bestellungen/:bestellungId/pdf` | Bestellung/Preisvereinbarung als PDF (`Bestellung_<Nummer>.pdf`; Briefpapier-Kopf und -Fußzeile, Lieferant, Vorhaben, Positionen, Netto/USt./Brutto, Hinweis) | Admin, Bauleiter (Mitarbeiter `403`) |
| `GET /projects/:id/rapport-pdf` | Rapportarbeiten als PDF herunterladen (`application/pdf`, `Content-Disposition: attachment`, Datei `Rapportarbeiten_<Projektnummer>.pdf`): je Tag eine eigene Seite (Tagesrapport) mit den Rapportstunden des Tages (`is_rapport`), dem an diesem Tag verbuchten Rapport-Material (`rapport`, Tag von `created_at` in `Europe/Berlin`) und den an diesem Tag verbuchten Rapport-Geräten (`rapport`, `booked_on`); Abschnitte „Rapportstunden“, „Material“, „Geräte“; ohne Preise/Zeitwerte. In der Oberfläche je Tag über `?date=YYYY-MM-DD`; ohne `date` alle Tage (je Seite), ungültiges Datum → `400` | angemeldet |
| `GET /projects/:id/bautagebuch-pdf?date=YYYY-MM-DD` | Bautagebuch eines Tages als PDF herunterladen (`application/pdf`, `Content-Disposition: attachment`, Datei `Bautagebuch_<Projektnummer>_<Datum>.pdf`): Wetter des Tages (Open-Meteo, Cache/Vorhersage/Archiv oder Hinweis), Abschnitte „Mitarbeiter“ (Zeiten ohne abgelehnte Einträge), „Ausgeführte Arbeiten“ (alle Bautagebuch-Zuordnungen mit Rapport-Kennzeichnung), „Material“, „Maschineneinsatz“ (alles an diesem Tag verbucht, jeweils mit Rapport-Kennzeichnung) und „Behinderungen, Anordnungen & Bemerkungen“ (Eintragungen des Tages), am Ende Unterschriftenfelder Ort/Datum, Auftraggeber, Auftragnehmer; ohne Preise/Zeitwerte; **nur für genehmigte Tage** (sonst `409` „Das Bautagebuch-PDF kann erst ausgegeben werden, wenn der Tag genehmigt ist.“); fehlendes/ungültiges Datum → `400` | angemeldet |
| `GET /time-entries?project_id&from&to` | Zeiteinträge (Filter nach Projekt/Zeitraum; Mitarbeiter: ohne Projektfilter nur eigene Einträge, mit `project_id` → `403`, da die Zeitenliste der Projektdetails nur für Admin/Bauleiter sichtbar ist) | angemeldet |
| `POST/PUT/DELETE /time-entries[/:id]` | Zeiteinträge erfassen/bearbeiten/löschen | angemeldet (eigene) bzw. Admin/Bauleiter |
| `POST /time-entries/:id/review` | Freigabe `{ decision: 'genehmigt' \| 'abgelehnt', review_note }` | Admin, Bauleiter |
| `GET /bautagebuch?project_id=…` | Bautagebuch eines Projekts: `{ days: [{ date, recorded_hours, allocated_hours, rapport_hours, rapport_materials (Anzahl Rapport-Material mit „Verbucht am“ = Tag), rapport_devices (Anzahl Rapport-Geräte mit `booked_on` = Tag), has_rapport (Rapportstunden, Rapport-Material oder Rapport-Geräte an diesem Tag vorhanden – steuert den „Rapport-PDF“-Button), behinderungen, anordnungen, bemerkungen (Eintragungen je Tag; null wenn leer), notes_updated_by_name, notes_updated_at, review_status („offen“ \| „genehmigt“ \| „abgelehnt“), review_note, reviewed_by_name, reviewed_at, open_hours, over_hours, complete, entries: [{ id, user_id, user_name, user_color, start_time, end_time, break_minutes, hours, activity, note, status … }], allocations: [{ id, kind, lv_item_id, position_no, position_title, description, hours, is_rapport, created_by_name, … }] }] }` – Tage mit erfassten Zeiten (alle Mitarbeiter, abgelehnte Einträge zählen nicht) bzw. Zuordnungen, neueste zuerst | angemeldet |
| `POST /bautagebuch` | Zeit zuordnen `{ project_id, date, kind: 'lv' \| 'nicht_vertraglich', lv_item_id?, description?, hours, is_rapport? }` (`lv_item_id` muss zum Projekt gehören; bei `nicht_vertraglich` ist `description` Pflicht; Summe der Zuordnungen ≤ erfasste Stunden des Tages, sonst `409`) | angemeldet |
| `PUT/DELETE /bautagebuch/:id` | Zuordnung bearbeiten (gleiche Felder/Regeln; eigene Stunden stehen wieder zur Verfügung) / löschen (Stunden werden wieder offen) | angemeldet |
| `GET /bautagebuch/notes?project_id&date` | Eintragungen eines Tages abrufen (für die Bautagebuch-Eingabe; liefert auch leere Felder, wenn noch nichts gespeichert ist) | angemeldet |
| `PUT /bautagebuch/notes` | Eintragungen eines Tages speichern `{ project_id, date, behinderungen?, anordnungen?, bemerkungen? }` (je max. 5.000 Zeichen, leer = `null`) → `{ notes: { project_id, date, behinderungen, anordnungen, bemerkungen, updated_at, updated_by_name } }`; genehmigter Tag → `409` | angemeldet |
| `POST /bautagebuch/review` | Bautagebuch-Tag prüfen: `{ project_id, date, decision: 'genehmigt' \| 'abgelehnt' \| 'offen', review_note? }` („offen“ = Genehmigung/Ablehnung zurücksetzen; Vermerk max. 2.000 Zeichen) → `{ review: { project_id, date, status, review_note, reviewed_by_name, reviewed_at } }` | Admin, Bauleiter |
| `POST/PUT/DELETE /bautagebuch[/:id]` | Zuordnungen anlegen/ändern/löschen – bei genehmigtem Tag `409` (gesperrt); Änderungen an abgelehntem Tag setzen ihn auf „offen“ zurück | angemeldet |
| `GET /planning?from&to` | Einsatzplanung im Zeitraum inkl. `crew_id`, `crew_name` und `devices` (Mitarbeiter: nur eigene; `hourly_rate` dort immer `null`); zusätzlich `absences: [{ id, user_id, user_name, type, date_from, date_to }]` (nur genehmigte Abwesenheiten im Zeitraum; Mitarbeiter nur eigene) für Anzeige und Konfliktprüfung | angemeldet |
| `GET /planning/active-project` | Heute (Europe/Berlin) zugeteiltes Projekt des angemeldeten Benutzers: bevorzugt aktuell laufender Einsatz (Zeitfenster oder ganztägig), sonst nächster Einsatz heute bzw. zuletzt beendeter → `{ date, project: { id, name, project_number, color, start_time, end_time } \| null }`; Grundlage für die Vorauswahl in Zeiterfassung/Bautagebuch/Fotos und den Projekte-Button der unteren Leiste | angemeldet |
| `POST/PUT/DELETE /planning[/:id]` | Einsätze planen/ändern/löschen `{ project_id, user_id, date, start_time, end_time, note, device_ids?: [...] }`; Geräte werden dem Projekt zugeordnet; Kolonnen-Einsätze einzeln gesperrt (`409`) | Admin, Bauleiter |
| `POST /planning/crews` | Kolonne planen `{ name, project_id, date, start_time, end_time, note, user_ids: [...], device_ids?: [...] }` (legt je Mitglied einen Einsatz an, ordnet Geräte der Kolonne + dem Projekt zu) | Admin, Bauleiter |
| `PUT/DELETE /planning/crews/:id` | Kolonne ändern (Mitglieder/Geräte/Zeiten; Einsätze werden neu aufgebaut) / entfernen (samt Kolonnen-Einsätzen) | Admin, Bauleiter |
| `GET /absences?from&to` | Abwesenheiten (Mitarbeiter: nur eigene) + Feiertage im Zeitraum; je Abwesenheit `status` (`beantragt` \| `genehmigt` \| `abgelehnt`), `decision_note`, `decided_at`, `decided_by_name`, `created_by_name` | angemeldet |
| `POST /absences` | Admin/Bauleiter: Urlaub/Krankheit direkt erfassen `{ user_id, type, date_from, date_to, note? }` → sofort `genehmigt`. Mitarbeiter: eigenen Urlaubsantrag stellen `{ type: 'urlaub', date_from, date_to, note? }` → `beantragt` (nur `urlaub`, für sich selbst; Krankheit → `400`); Überschneidung mit nicht abgelehnten Einträgen/Anträgen → `409` | angemeldet (Rollenregeln siehe Beschreibung) |
| `POST /absences/:id/decision` | Urlaubsantrag entscheiden `{ decision: 'genehmigt' \| 'abgelehnt', decision_note? }` (Ablehnung nur mit Begründung; nur Anträge mit Status `beantragt`, sonst `409`) → `{ absence }` | Admin, Bauleiter |
| `DELETE /absences/:id` | Abwesenheit löschen (Admin/Bauleiter alle; Mitarbeiter nur eigene offene Anträge, sonst `403`/`409`) | angemeldet (siehe Beschreibung) |
| `POST /absences/holidays`, `DELETE /absences/holidays/:id` | Feiertage anlegen/löschen `{ date, name }` | Admin, Bauleiter |
| `GET /materials?project_id` | Materialliste inkl. Art (`origin`), `rapport` (Rapportleistung), `created_at` (Verbucht am) und verknüpftem Lieferschein (`delivery_note_id`, `delivery_note_filename`, `delivery_note_mime_type`, `delivery_note_created_at`, `delivery_note_kind`: `stock` = gespeichertes Lieferschein-PDF aus Lager – auch bei gemeinsamem Lieferschein mehrerer Materialien, `pdf` = hochgeladenes PDF, `image` = Bild-Lieferschein, `file` = Word/Excel/PowerPoint/DWG; alle Projekte oder gefiltert) | angemeldet |
| `POST /materials` | Material für ein Projekt verbuchen (auch dasselbe Material mehrfach, z. B. an verschiedenen Tagen) `{ project_id, name, quantity, unit, origin, price?, note, delivery_note?: { filename, data_base64 }, create_delivery_note? }` (`origin`: `vom_lager` \| `zum_lager` \| `lieferant`; `price` = optionaler Preis netto je Einheit, wird bei Mitarbeitern ignoriert/`null`; `zum_lager` bucht auf das Lagermaterial: +Menge; `delivery_note` für Art `lieferant`: PDF, JPG/PNG/WebP, Word, Excel, PowerPoint oder DWG, max. 15 MB, Signaturprüfung, Dateiname mit Endung). `create_delivery_note: true` bei `vom_lager`/`zum_lager` legt zusätzlich einen Lieferschein (PDF) mit dieser Materialposition an und speichert das PDF direkt (`data`, `mime_type: 'application/pdf'`, `is_stock = true`): bei `vom_lager` wird die Menge vom passenden Lagerartikel (Name + Einheit) abgebucht (fehlt er → `400`, zu wenig Bestand → `409`, Transaktion wird zurückgerollt), bei `zum_lager` ändert der Lieferschein den Bestand nicht → `201 { material }` (mit `delivery_note_kind: 'stock'`) | angemeldet (alle Rollen; ohne Preise für Mitarbeiter) |
| `POST /materials/delivery-note` | Gemeinsamen Lieferschein (PDF, aus Lager) für eine oder mehrere Materialbuchungen desselben Tages erstellen `{ project_id, material_ids: [...], title?, recipient?, note? }` – Materialien müssen zum Projekt gehören, Art `vom_lager`/`zum_lager` haben, am selben Tag verbucht sein und dürfen noch keinen Lieferschein haben (`409`); „Vom Lager“ bucht die Menge vom passenden Lagerartikel ab (`400`/`409`), „Zum Lager“ ändert den Bestand nicht; Positionen werden über `delivery_note_items.material_id` verknüpft, das PDF wird direkt gespeichert und in der Bauakte hinterlegt → `201 { note_id }` | angemeldet (alle Rollen) |
| `PUT/DELETE /materials/:id` | Material in der Projekt-Materialliste bearbeiten/löschen `{ project_id, name, quantity, unit, origin, price?, note, delivery_note?: { filename, data_base64 } }` (`delivery_note` wie bei `POST`: PDF, Bilder, Word/Excel/PowerPoint oder DWG; `rapport` bleibt beim Ändern unangetastet; `zum_lager`: Differenz bzw. −Menge, nie unter 0; beim Löschen bleibt ein verknüpfter Lieferschein erhalten). Mitarbeiter: ohne Preisänderung (vorhandener Preis bleibt erhalten, gesendeter Preis wird ignoriert) | angemeldet (alle Rollen; Preise nur Admin/Bauleiter) |
| `PUT /materials/:id/rapport` | Rapport-Kennzeichnung setzen/aufheben `{ rapport: true \| false }` → `{ material }` (übrige Felder unverändert) | angemeldet |
| `PUT /materials/:id/price` | Preis netto je Einheit direkt in der Zeile ändern `{ price }` (Zahl ≥ 0, bis 4 Nachkommastellen; `null`/leer entfernt den Preis) → `{ material }`; Menge, Art, Notiz und Lagerbestand bleiben unverändert | Admin, Bauleiter (Mitarbeiter `403`) |
| `GET /lv?project_id=…` | Leistungsverzeichnis eines Projekts: `{ header, titles }` – `header` = Projekt-/Vergabekopf (`project_name`, `client`, `bidder`, `tender_number`, `phase`, `currency`, `tax_rate`), `titles` = Baum aus Gliederungsebenen (`parent_id`, `kind` = `los`\|`titel`\|`untertitel`, `title_no`, `name`, `items`, `children`); Positionen mit `position_no`, `short_text`, `description` (Langtext), `quantity`, `unit`, `unit_price`, `total_price`, `position_type` (`normal`\|`bedarf`\|`wahl`\|`zulage`). Für Mitarbeiter sind `unit_price`/`total_price` immer `null`. | angemeldet |
| `PUT /lv/header` | Projekt- & Vergabekopf speichern `{ project_id, project_name, client, bidder, tender_number, phase, currency, tax_rate }` | Admin, Bauleiter |
| `POST /lv/import` | GAEB-Datei importieren (DA XML `.x83`…, GAEB 90 `.d83`…, GAEB 2000 `.p83`…) `{ project_id, filename, data_base64, mode?: 'append' \| 'replace' }` → `{ header, titles, imported: { titles, items, mode, filename, format } }` (Standard `append`: Titel hinten anfügen, Kopfdaten nur fehlende ergänzen; `replace`: Gliederung/Positionen löschen und Kopfdaten ersetzen; Transaktion) | Admin, Bauleiter |
| `POST/PUT/DELETE /lv/titles[/:id]` | Gliederungsebene anlegen/ändern/löschen `{ project_id, parent_id?, kind?, title_no, name }` (`kind`: `los`\|`titel`\|`untertitel`; `parent_id` = übergeordneter Titel; Zyklusschutz; Löschen entfernt Untertitel + Positionen) | Admin, Bauleiter |
| `POST/PUT/DELETE /lv/items[/:id]` | Position anlegen/ändern/löschen `{ title_id, position_no, short_text?, description?, quantity, unit, position_type?, unit_price? }` (mind. Kurz- oder Langtext; `position_type`: `normal`\|`bedarf`\|`wahl`\|`zulage`; `total_price` = `Menge × unit_price`) | Admin, Bauleiter |
| `GET /aufmass/sheets/:id/pdf` | Mengennachweis als PDF nach REB 23.003 ausgeben (Deckblatt mit verwendeten Formeln und Übersicht, Mengenverzeichnis nach Ordnungszahl sortiert) → `application/pdf` (`Content-Disposition: attachment`); legt automatisch eine Kopie in der Bauakte ab (`kind = aufmass`, `visible_to_employees = false`) und protokolliert die Ausgabe im LV-Verlauf | Admin, Bauleiter |
| `GET /delivery-notes?project_id` | Lieferscheinliste eines Projekts (Kategorie „Lieferscheine“ der Bauakte; Metadaten inkl. `filename`, `mime_type`, `size_bytes`, `is_stock`, Positionen; ohne Dateiinhalt) inkl. `bestellung_id`, `bestellung_nummer`, `check_status` (`offen` \| `geprueft` \| `beanstandet`), `check_note`, `check_result`, `checked_by_name`, `checked_at`; für Mitarbeiter sind `bestellung_id`, `bestellung_nummer` und `check_result` immer `null` | angemeldet |
| `POST /delivery-notes` | Lieferschein-Datei hochladen `{ project_id, title, note, filename, data_base64, bestellung_id? }` – **in der Kategorie „Lieferscheine“ dieselben Dateitypen wie in allen Bauakte-Kategorien:** PDF, JPG/PNG/WebP, DOC/DOCX, XLS/XLSX, PPT/PPTX oder DWG, max. 15 MB (Signaturprüfung; MIME-Typ aus Signatur, Office/DWG zusätzlich über die Endung); `bestellung_id` optional nur für Admin/Bauleiter (Bestellung muss zum Projekt gehören, sonst `400`/`403`) | angemeldet (alle Rollen) |
| `PUT /delivery-notes/:id/check` | Lieferschein prüfen (Wareneingang) `{ status: 'geprueft' \| 'beanstandet' \| 'offen', check_note?, items?: [{ item_id, quantity_delivered?, price_delivered? }] }`; ohne `items` gelten Bestellmenge/-preis; Abweichung bei Menge/Preis + `geprueft` → `400` („beanstandet“ wählen); `offen` setzt Prüfung/Ergebnis zurück; Ergebnis je Position in `check_result` (`items`, `deviations`); aus Lager erstellte Lieferscheine → `400`; Rückgabe `{ note }` | Admin, Bauleiter (Mitarbeiter `403`) |
| `POST /delivery-notes/stock` | Lieferschein aus Lagermaterial erstellen `{ project_id, title, recipient, note, items: [{ stock_item_id, quantity }] }` (bucht Bestand ab; nicht genügend Bestand → `409`; das PDF wird direkt gespeichert; die Oberfläche nutzt stattdessen `POST /materials/delivery-note`) | angemeldet (alle Rollen) |
| `GET /delivery-notes/:id/file` | Datei eines hochgeladenen Lieferscheins (PDF, JPG/PNG/WebP, DOC/DOCX, XLS/XLSX, PPT/PPTX oder DWG); PDFs inline (`Content-Disposition: inline`), Bilder inline, Word/Excel/PowerPoint/DWG als Download (`Content-Disposition: attachment`) | angemeldet |
| `GET /delivery-notes/:id/image` | Bild eines hochgeladenen Lieferscheins (JPG/PNG/WebP; für ältere Verweise, liefert auch hochgeladene PDF-Dateien mit ihrem MIME-Typ aus); bei aus Lagermaterial erstellten Lieferscheinen → `404` | angemeldet |
| `GET /delivery-notes/:id/pdf` | PDF eines aus Lagermaterial erstellten Lieferscheins; standardmäßig **inline** (`Content-Disposition: inline`, öffnet sich direkt im Browser), mit `?download=1` als Download (`attachment`); liefert die gespeicherte PDF-Datei, für ältere Lieferscheine ohne Datei wird das PDF aus den Positionen erzeugt | angemeldet |
| `DELETE /delivery-notes/:id` | Lieferschein löschen (bei Lager-Lieferscheinen wird der Bestand zurückgebucht) | Admin, Bauleiter oder Ersteller:in |
| `GET /project-files?project_id&category` | Dateien eines Projekts (Bauakte-Kategorien ohne Lieferscheine) als Metadaten (ohne Dateiinhalt) inkl. `category`/`category_label` (`bild` = Bilder, `aufmass` = Aufmaße, `plan` = Pläne und Dateien, `schriftverkehr` = Schriftverkehr, `dokumentation` = Dokumentation; `kind` bleibt als Alias erhalten), `latitude`/`longitude` (aus EXIF/Gerätestandort, nur bei Bildern; sonst `null`) und `visible_to_employees`; optionaler Filter `category` (Alias `kind`); zusätzlich `categories: [{ key, label }]`; ohne Filter alle Dateien des Projekts. Mitarbeiter sehen nur Dateien mit `visible_to_employees = true` und ohne `kalkulation_doc_type` (Dokumente aus der Vorkalkulation sind nie sichtbar) | angemeldet |
| `POST /project-files` | Datei hochladen und Kategorie zuordnen `{ project_id, category: 'bild' \| 'aufmass' \| 'plan' \| 'schriftverkehr' \| 'dokumentation' (Alias: kind), title?, note?, filename?, data_base64, latitude?, longitude?, visible_to_employees? }` – **in allen Kategorien** erlaubt: PDF, JPG/PNG/WebP, DOC/DOCX, XLS/XLSX, PPT/PPTX oder DWG (max. 15 MB, Signaturprüfung; MIME-Typ wird aus der Signatur erkannt, Office/DWG zusätzlich über die Endung); `latitude`/`longitude` nur bei Bilddateien in der Kategorie `bild` (EXIF hat Vorrang, sonst gültige Gerätekoordinaten aus der Browser-Standortabfrage); `visible_to_employees` nur bei den Dokument-Kategorien `plan`, `schriftverkehr`, `dokumentation` (Standard `true`; von Mitarbeitern hochgeladene Dateien sind immer sichtbar) → `201 { file }` inkl. `category`/`category_label` | angemeldet (alle Rollen, alle Kategorien) |
| `GET /project-files/:id/file` | Datei ausliefern (Bild/PDF inline, PDF mit `Content-Disposition: inline`; Word/Excel/PowerPoint/DWG als Download mit `Content-Disposition: attachment`); nicht freigegebene Dateien (`visible_to_employees = false`) liefern für Mitarbeiter `403` | angemeldet (Mitarbeiter nur freigegebene Dateien) |
| `PATCH /project-files/:id/visibility` | Freigabe für Mitarbeiter ändern `{ visible_to_employees: true \| false }` (nur Dokument-Kategorien `plan`, `schriftverkehr`, `dokumentation`; Dokumente aus der Vorkalkulation mit `kalkulation_doc_type` können nicht freigegeben werden → `400`) | Admin, Bauleiter (Mitarbeiter `403`) |
| `DELETE /project-files/:id` | Datei löschen (in allen Kategorien) | Admin, Bauleiter oder Ersteller:in (Mitarbeiter nur eigene) |
| `GET /kalkulation/arbeitsbereiche`, `POST /kalkulation/arbeitsbereiche`, `PUT/DELETE /kalkulation/arbeitsbereiche/:id` | Arbeitsbereiche: Liste / anlegen / ändern / löschen `{ number, name, method: 'zuschlag1'\|'zuschlag2', distribution: 'gleich'\|'ungleich', settings: { gleich{bgk,agk,wug}, bgk{lohn_geraete,lohn_rest,geraet,material,sonstiges,pflanze,entsorgung,fremdunternehmer}, agk{lohn,…}, wug{lohn,…}, agk_pct, wug_pct, plant_mode: 'kalkulieren'\|'katalog_vk', ek_rabatt_pct, vk_rabatt_pct, fixkosten_pct_umsatz, soll_db_std, ziel_db_std } }` → `{ items }` bzw. `{ item }`; doppelte Nummer `409` | Admin, Bauleiter |
| `GET /kalkulation` | Liste der Vorkalkulationen mit Summen (`base_total`, `bgk_total`, `agk_total`, `wug_total`, `surcharge_total`, `herstellkosten_total`, `selbstkosten_total`, `net_total`, `vat_amount`, `gross_total`, `lohn_hours`), **`status`** (`angebot_in_bearbeitung` \| `angebot_abgegeben` \| `auftrag_erhalten` \| `auftrag_nicht_erhalten`), Verfahren/Verteilung (`method`, `distribution`), `arbeitsbereich_id`, verknüpftem Projekt | Admin, Bauleiter |
| `PUT /kalkulation/:id/status` | Status der Kalkulation setzen `{ status: 'angebot_in_bearbeitung' \| 'angebot_abgegeben' \| 'auftrag_erhalten' \| 'auftrag_nicht_erhalten' }` → `{ id, status }`; ungültiger Status `400` | Admin, Bauleiter |
| `POST /kalkulation` | Vorkalkulation anlegen `{ title, client_name?, client_address?, site_address?, description?, note?, vat_rate?, arbeitsbereich_id?, ansatz? }` (Nummer `K-JJJJ-NNN`; `ansatz` wird aus dem Arbeitsbereich kopiert, sonst Standardansatz bzw. eigene Angaben; Altfelder `surcharge_*` werden als Z1 ungleich übernommen) → `{ kalkulation, project }` | Admin, Bauleiter |
| `GET /kalkulation/:id` | Vorkalkulation mit `ansatz` (normalisiert), LV-Baum (`titles`), Positionen (`positions`: je Position `quantity`, `unit`, `price_override`, `has_price_override`, `price_adjustment`, `components`, `einzelkosten`, `bgk`, `agk`, `wug`, `herstellkosten`, `selbstkosten`, `netto`/`total_price`, kalkulierter `unit_price`/EP (oder manueller Override), `calculated`, `has_custom_ansatz`, `lohn_hours`), `calc` (`method`, `distribution`, `categories` mit EKT/BGK/AGK/WuG/Netto, Summen inkl. HK/SK, `component_net_total`, `price_adjustment_total`, `db` = Deckungsbeitragsrechnung bei Z1, Zähler, `lohn_hours`), `documents`, `project` | Admin, Bauleiter |
| `PUT /kalkulation/:id` | Grunddaten, Kopfdaten (`project_name`, `service_name`, `tender_date`, `bidder`, `tender_number`, `phase`, `currency`), USt., `arbeitsbereich_id` und `ansatz` (Kalkulationsansatz, gleiche Struktur wie Arbeitsbereich `settings` + `method`/`distribution`) ändern; Teil-Updates ohne `title`/`ansatz` erhalten die übrigen Felder | Admin, Bauleiter |
| `DELETE /kalkulation/:id` | Vorkalkulation löschen (LV, Bestandteile und Dokumentnummern werden entfernt; ein verknüpftes Projekt bleibt bestehen) | Admin, Bauleiter |
| `GET /kalkulation/stammdaten?category` | Kalkulations-Stammdaten (Teilleistungen, optional gefiltert nach `lohn\|geraet\|material\|sonstiges\|pflanze\|entsorgung\|fremdunternehmer` = Fremdleistung) → `{ items: [{ id, category, name, unit, unit_price, note, … }] }` | Admin, Bauleiter |
| `POST/PUT/DELETE /kalkulation/stammdaten[/:id]` | Stammdaten-Position (Teilleistung) anlegen/ändern/löschen `{ category, name, unit, unit_price, note? }` | Admin, Bauleiter |
| `GET /kalkulation/stammdaten-positionen` | Vorkalkulierte Stammdatenpositionen → `{ items: [{ id, description (Kurztext), long_text, unit, note, arbeitsbereich_id, arbeitsbereich: { id, number, name, method, distribution } \| null, components: [{ id, category, stammdaten_id, description, quantity, unit, unit_cost, base_cost, bgk_amount, agk_amount, wug_amount, net_price, … }], component_count, calculated, calc: { method, distribution, base (EKT), bgk, agk, wug, surcharge, herstellkosten, selbstkosten, net (EP netto je Einheit) }, … }] }` (Bestandteile und `calc` je 1 Einheit; Vorschau mit Ansatz des Arbeitsbereichs, sonst Standardansatz Z1 ungleich) | Admin, Bauleiter |
| `GET /kalkulation/kataloge` | Kataloge inkl. Materialien → `{ kataloge: [{ id, name, note, created_by_name, created_at, updated_at, artikel: [{ id, katalog_id, article_no, name, unit, unit_price, note, sort_order, … }] }] }` | Admin, Bauleiter |
| `POST /kalkulation/kataloge`, `PUT/DELETE /kalkulation/kataloge/:id` | Katalog anlegen/ändern/löschen `{ name, note? }` → `{ katalog }` bzw. `{ ok: true }`; Löschen entfernt die Katalogmaterialien | Admin, Bauleiter |
| `POST /kalkulation/kataloge/:id/artikel`, `PUT/DELETE /kalkulation/kataloge/:id/artikel/:artikelId` | Katalogeintrag anlegen/ändern/löschen `{ category? (Standard 'material'), article_no?, name, unit, unit_price, note? }` → `{ artikel }` bzw. `{ ok: true }`; Preis ≥ 0 (4 Dezimalstellen); `category` eine der sieben Kostenarten | Admin, Bauleiter |
| `PUT /kalkulation/stammdaten/order` | Gemeinsame Reihenfolge der Kostenarten-Stammdaten und Kataloge speichern `{ items: [{ type: 'stamm' \| 'katalog', id }] }` (vollständige Liste in Anzeige-Reihenfolge; `sort_order` = Position 1…n) → `{ ok: true }` | Admin, Bauleiter |
| `POST /kalkulation/stammdaten/:id/in-katalog` | Stammdaten-Eintrag in einen Katalog verschieben `{ katalog_id }` → `201 { artikel, katalog_id, katalog_name }` (Kostenart, Bezeichnung, Einheit, Preis, Notiz bleiben erhalten; Eintrag wird hinten im Katalog angefügt, ursprünglicher Stammdaten-Eintrag gelöscht) | Admin, Bauleiter |
| `POST /kalkulation/kataloge/:id/artikel/:artikelId/in-stammdaten` | Katalogeintrag zurück in die Stammdaten verschieben → `201 { item }` (wird hinten angefügt; Artikelnummer ggf. als „Art.-Nr. …“ in der Notiz) | Admin, Bauleiter |
| `PUT /kalkulation/stammdaten-positionen/order` | Reihenfolge der Stammdatenpositionen speichern `{ ids: [id, …] }` (`sort_order` = Position 1…n) → `{ ok: true }` | Admin, Bauleiter |
| `POST/PUT/DELETE /kalkulation/stammdaten-positionen[/:id]` | Stammdatenposition anlegen/ändern (Bestandteile werden ersetzt; ohne `components` bleiben bestehende erhalten)/löschen `{ description (Kurztext), long_text?, unit, note?, arbeitsbereich_id?, components: [{ category, stammdaten_id?, description?, quantity, unit?, unit_cost? }] }` – mindestens ein Bestandteil, Menge/Einheit/Preis je Einheit der Stammdatenposition; `stammdaten_id` muss zur Kostenart passen; `long_text` max. 20.000 Zeichen | Admin, Bauleiter |
| `POST /kalkulation/:id/titles`, `PUT/DELETE /kalkulation/:id/titles/:titleId` | Gliederungsebene anlegen/ändern/löschen `{ title_no?, name, kind?: 'los' \| 'titel' \| 'untertitel', parent_id? }` (OZ automatisch: oberste Ebene `01`, `02` …, Untertitel `01.01`, …; bestehende OZ bleiben ohne Angabe erhalten; Zyklusschutz; Löschen entfernt Untertitel, Positionen und Bestandteile) | Admin, Bauleiter |
| `POST /kalkulation/:id/positions`, `PUT/DELETE /kalkulation/:id/positions/:positionId` | LV-Position anlegen/ändern/löschen `{ title_id, position_no?, short_text?, description?, quantity, unit?, position_type?: 'normal' \| 'bedarf' \| 'wahl' \| 'zulage', stammdaten_position_id?, price_override? }` (OZ automatisch `<Titel-OZ>.0010`, `.0020` …; bestehende OZ bleiben ohne Angabe erhalten; mind. Kurz- oder Langtext; nur `POST`: optionale `stammdaten_position_id` übernimmt fehlende Texte/Einheit aus der Stammdatenposition und kopiert deren Bestandteile (Menge je LE) atomar mit in die neue Position → `{ position, position.components }`; unbekannte Stammdatenposition `404`; `price_override` = optionaler manueller EP netto je Einheit, `null`/leer setzt auf Kalkulation aus Bestandteilen zurück; Teil-Updates z. B. nur `{ quantity }`, `{ unit }` oder `{ price_override }` erhalten die übrigen Felder) | Admin, Bauleiter |
| `PUT /kalkulation/:id/titles/:titleId/move` | Titel verschieben `{ parent_id: number \| null, index }` (Zielindex bei den Geschwistern unter `parent_id`, 0-basiert; Zyklus/Selbst-Unterordnung `400`, unbekannter Titel `404`, unbekannter Parent `400`; sortiert alte und neue Geschwister neu; OZ bleiben unverändert) | Admin, Bauleiter |
| `PUT /kalkulation/:id/positions/:positionId/move` | LV-Position verschieben `{ title_id, index }` (Ziel-Titel und 0-basierter Index innerhalb der Positionen dieses Titels; sortiert alten/neuen Titel neu; unbekannte Position `404`) | Admin, Bauleiter |
| `POST /kalkulation/:id/renumber` | Alle Titel- und Positions-OZ nach aktueller LV-Struktur neu vergeben (oberste Titel `01`…, Untertitel hierarchisch, Positionen je Titel `0010`, `0020` …; sortiert Geschwister/Positionen lückenlos) → `{ ok: true, titles, positions }` | Admin, Bauleiter |
| `PUT/DELETE /kalkulation/:id/positions/:positionId/ansatz` | Abweichende Zuschläge der Position speichern `{ bgk{cat}, agk{cat}, wug{cat}, agk_pct?, wug_pct? }` (fehlende Werte = effektive LV-Sätze; Kategorien Lohn/Gerät/Material/Sonstiges/Pflanze/Entsorgung/Fremdleistung) / auf LV-Ansatz zurücksetzen (`DELETE`) | Admin, Bauleiter |
| `POST /kalkulation/:id/positions/:positionId/components`, `PUT/DELETE …/components/:componentId` | Teilleistung/Kalkulationsbestandteil anlegen/ändern/löschen `{ category, stammdaten_id?, description?, quantity, unit?, unit_cost? }` – Menge/Einheit/Preis werden ohne Angabe aus der Stammdaten-Position übernommen; Stammdaten müssen zur Kostenart passen | Admin, Bauleiter |
| `POST /kalkulation/:id/positions/:positionId/components/from-stammdatenposition` | Bestandteile einer Stammdatenposition übernehmen `{ stammdaten_position_id }` → `201 { components, stammdaten_position }`; alle Bestandteile werden als Teilleistungen (Menge je LE, Einheit, EKT-Preis, Stammdatenbezug) an die LV-Position angehängt; unbekannte Stammdatenposition `404` | Admin, Bauleiter |
| `POST /kalkulation/:id/import` | GAEB-Datei importieren `{ filename, data_base64, mode?: 'append' \| 'replace' }` (DA XML, GAEB 90, GAEB 2000; max. 10 MB) → `{ kalkulation, project, imported: { titles, positions, mode, filename, format } }`; Kopfdaten werden übernommen/ergänzt (bei `replace` ersetzt); Preise werden nicht übernommen | Admin, Bauleiter |
| `GET /kalkulation/:id/gaeb-export?format=x84\|x83` | LV als GAEB DA XML 3.3 exportieren (`x84` = Angebotsabgabe mit kalkulierten Preisen, Standard; `x83` = Angebotsaufforderung ohne Preise) → `application/xml`, `Content-Disposition: attachment; filename="LV_<Kalkulationsnummer>.x84\|.x83"`; ohne LV `409` | Admin, Bauleiter |
| `GET /kalkulation/:id/efb-221` | **EFB 221** (Preisermittlung bei Zuschlagskalkulation) als automatisch ausgefülltes PDF auf dem unveränderten amtlichen VHB-Formblatt (Stand 2023, 2 Seiten) → `application/pdf`, `Content-Disposition: attachment; filename="EFB_221_<Kalkulationsnummer>.pdf"`; ohne LV-Positionen `409`; erzeugt keine Dokumentnummer/keinen DB-Eintrag | Admin, Bauleiter |
| `GET /kalkulation/:id/efb-223` | **EFB 223** (Aufgliederung der Einheitspreise) als automatisch ausgefülltes PDF auf dem unveränderten amtlichen VHB-Formblatt (Stand 2023; weitere Blätter bei mehr als 15 Positionen) → `application/pdf`, `Content-Disposition: attachment; filename="EFB_223_<Kalkulationsnummer>.pdf"`; ohne LV-Positionen `409`; erzeugt keine Dokumentnummer/keinen DB-Eintrag | Admin, Bauleiter |
| `GET /kalkulation/:id/pdf?type=…` | PDF ausgeben: `type=kostenvoranschlag \| angebot \| auftragsbestaetigung` → `application/pdf` mit `Content-Disposition: attachment; filename="<Titel>_<Nummer>.pdf"`; jede Ausgabe erzeugt ein neues Dokument mit der nächsten Nummer desselben Typs/Jahres (z. B. `AN-2026-0001`, danach `AN-2026-0002`) und speichert es in `kalkulation_documents`; bei verknüpftem Projekt (`kalkulationen.project_id`) wird jedes Dokument als neue Datei in der Bauakte (`project_files.kind='plan'`, `visible_to_employees=FALSE`, `kalkulation_id`, `kalkulation_doc_type`) gespeichert, ältere Dateien bleiben erhalten; ohne LV-Positionen `409`; `type=rechnung` (oder anderer Typ) → `400` (Rechnungs-PDF-Export entfernt) | Admin, Bauleiter |
| `POST /kalkulation/:id/auftrag` | Vorkalkulation als Auftrag übernehmen: setzt den Kalkulationsstatus auf `auftrag_erhalten`, legt Projekt `GA-JJJJ-NNN` (Status `geplant`) an, übernimmt das LV (Kopf inkl. GAEB-Kopfdaten, Gliederung, Positionen mit kalkulierten Preisen und zur Verfügung stehenden Stunden `hours`; offene Positionen ohne Preis), legt Kopien von Angebot, Auftragsbestätigung und (falls vorhanden) Kostenvoranschlag als PDF unter „Pläne und Dateien“ (`project_files.kind='plan'`, `visible_to_employees=false`) ab und verknüpft die Vorkalkulation mit dem Projekt → `{ kalkulation, project }`; ohne Positionen `400`, wenn bereits verknüpft `409` | Admin, Bauleiter |
| `GET /kalkulation/jahresplanungen` | Jahresplanungen (Übersicht) inkl. Zeitraum, Anlegender/zuletzt bearbeitender Person und Kennzahlen (`umsatz`, `ergebnis`, `kosten`, `produktivstunden`, `mitarbeiter`, `arbeitsbereiche`) → `{ planungen }` | nur Admin |
| `POST /kalkulation/jahresplanungen` | Jahresplanung anlegen `{ title, note?, start_year, start_month?, productive_weeks?, lohnnebenkosten_pct? }`; übernimmt vorhandene Arbeitsbereiche mit gleichmäßiger Umlage (Summe 100 %) und Planumsatz 0 → `201 { plan }` | nur Admin |
| `GET /kalkulation/jahresplanungen/:id` | Jahresplanung mit `bereiche`, `mitarbeiter`, `geraete`, `einzelkosten`, `gemeinkosten` und berechneter Auswertung `calc` (`period`, `areas`, `totals`, `employees`, `devices`, `directCosts`, `overheads`) → `{ plan }` | nur Admin |
| `PUT /kalkulation/jahresplanungen/:id` | Jahresplanung komplett speichern `{ title, note, start_year, start_month, productive_weeks, lohnnebenkosten_pct, bereiche: [{ bereich_id, umlage_pct, umsatz }], mitarbeiter: [{ user_id?, name, pay_type?, pay_amount?, employed_from?, employed_to?, productive_hours, area_split }], geraete: [{ device_id?, name, bereich_id?, hours_year, fixed_cost, variable_rate }], einzelkosten: [{ category, description, amount_year, bereich_id? }], gemeinkosten: [{ kind: 'agk'\|'bgk', description, amount_year, bereich_id? }] }` (ersetzt die Unterpositionen in einer Transaktion; Umlage-Summe muss 100 % ergeben, Mitarbeiterverteilung je Mitarbeiter ≤ 100 %) → `{ plan }` | nur Admin |
| `POST /kalkulation/jahresplanungen/:id/copy` | Planung kopieren `{ mode?: 'variante' \| 'folgejahr' }` (`folgejahr`: Beginn +1 Jahr, Beschäftigungszeiträume +1 Jahr) → `201 { plan }` | nur Admin |
| `DELETE /kalkulation/jahresplanungen/:id` | Jahresplanung mit allen Unterpositionen löschen → `{ ok: true }` | nur Admin |
| `GET /kalkulation/:id/preisanfragen` | Preisanfragen der Vorkalkulation inkl. Positions-Snapshot, Lieferanten, Status und Angebotspreisen (`positions`, `suppliers[].offers`) + `smtp_configured` | Admin, Bauleiter |
| `POST /kalkulation/:id/preisanfragen` | Preisanfrage anlegen `{ position_ids: [...], supplier_ids: [...], title?, subject?, message?, due_date? }` (Lieferanten müssen Art `lieferant` und E-Mail haben) → `201 { preisanfrage }` | Admin, Bauleiter |
| `PUT /kalkulation/preisanfragen/:pfId` | Preisanfrage/Preisspiegel speichern `{ title?, subject?, message?, due_date?, suppliers?: [{ id, status?: 'offen'\|'angefragt'\|'angebot', offers?: [{ position_id, unit_price?, offered_quantity?, note? }] }] }` → `{ preisanfrage }` | Admin, Bauleiter |
| `DELETE /kalkulation/preisanfragen/:pfId` | Preisanfrage inkl. Positionen/Lieferanten/Angebotspreise löschen | Admin, Bauleiter |

| `POST /kalkulation/preisanfragen/:pfId/send` | Preisanfrage per E-Mail senden (je Lieferant mit **Preisanfrage-PDF und GAEB-Datei `.x83`** als Anhänge; E-Mail-Text ohne Positionsliste; setzt Status `angefragt` und `sent_at`) → `{ preisanfrage, results }`; ohne SMTP-Konfiguration `503`; `{ mark_only: true, supplier_ids? }` markiert nur als angefragt | Admin, Bauleiter |
| `GET /kalkulation/preisanfragen/:pfId/preisanfrage-pdf?supplier_id` | Preisanfrage als Blankett-PDF (ohne EP/GP) für einen Lieferanten | Admin, Bauleiter |
| `GET /kalkulation/preisanfragen/:pfId/eml?supplier_id` | E-Mail-Entwurf (`.eml`, `message/rfc822`, `X-Unsent: 1`) für einen Lieferanten mit **Preisanfrage-PDF und GAEB-Datei `.x83`** als Anhänge; Text ohne Positionsliste | Admin, Bauleiter |
| `GET /kalkulation/preisanfragen/:pfId/gaeb` | GAEB-DA-XML-Datei `.x83` mit den angefragten Positionen (Titelpfad/Positionsart aus der Momentaufnahme, ohne Preise) | Admin, Bauleiter |
| `GET /kalkulation/:id/preisspiegel-pdf?ids=1,2,…` | Preisspiegel als Querformat-PDF (`Preisspiegel_<Kalkulationsnummer>.pdf`): Preise der ausgewählten Preisanfragen einer Vorkalkulation je Position nebeneinander (günstigster Preis fett, teuerster kursiv, Summen je Lieferant) | Admin, Bauleiter |
| `GET /stock-items` | Lagermaterial (Firmenlager) inkl. `min_stock`, `max_stock` und `price` (Preis für Mitarbeiter `null`) | angemeldet |
| `POST/PUT/DELETE /stock-items[/:id]` | Lagermaterial pflegen `{ name, unit, stock, price?, min_stock?, max_stock?, note }` (`price` optional netto je Einheit; `min_stock`/`max_stock` optional ≥ 0, Mindestbestand ≤ Höchstbestand) | Admin, Bauleiter |
| `GET /addresses?type` | Adressen (Kunden, Lieferanten & Mitarbeiter) inkl. `phone2`, `mobile`, `fax`, `email2`, `website`, optional gefiltert nach `type=kunde\|lieferant\|mitarbeiter` | angemeldet |
| `POST/PUT/DELETE /addresses[/:id]` | Adresse erfassen/ändern/löschen `{ type: 'kunde' \| 'lieferant' \| 'mitarbeiter', name, contact_name, street, zip, city, phone, phone2, mobile, fax, email, email2, website, note }`; Löschen oder Ändern der Art weg von `mitarbeiter` entfernt Verknüpfungen zu Mitarbeitern (`users.address_id` → `NULL`) | Admin, Bauleiter |
| `GET /devices?kind` | Geräteliste des Betriebs, optional gefiltert nach `kind=geraet\|kleingeraet`; für Mitarbeiter ist `hourly_rate` immer `null` | angemeldet |
| `POST/PUT/DELETE /devices[/:id]` | Gerät erfassen/ändern/löschen `{ name, kind, hourly_rate, note }` (bei `kleingeraet` wird `hourly_rate` immer `NULL` – pauschal ohne Zeitwert) | Admin, Bauleiter |
| `PUT /devices/:id/hourly-rate` | Preis/Zeitwert (€/h) direkt in der Zeile ändern `{ hourly_rate }` (Zahl 0–100000, 2 Nachkommastellen; `null`/leer entfernt den Zeitwert; bei `kleingeraet` `400`) → `{ device }`; gilt für die Geräteliste des Betriebs | Admin, Bauleiter (Mitarbeiter `403`) |
| `GET /project-devices?project_id` | Geräteliste eines Projekts (bzw. alle Zuordnungen) inkl. Gerätedaten, `booked_on` (Verbucht am), `hours` (Einsatzzeit) und `rapport` (Rapportleistung); für Mitarbeiter `hourly_rate: null` | angemeldet |
| `POST /project-devices` | Gerät für ein Projekt verbuchen (auch dasselbe Gerät mehrfach, z. B. an verschiedenen Tagen) `{ project_id, device_id, note, booked_on?, hours? }` (`booked_on` Standard heute, `hours` z. B. 8; `rapport` startet `false`) → `201 { item }` | angemeldet (alle Rollen) |
| `PUT /project-devices/:id` | Buchung ändern `{ note, booked_on, hours }` (fehlende Felder bleiben erhalten; `hours: ''` leert die Einsatzzeit; `rapport` bleibt unangetastet) / entfernen | angemeldet (alle Rollen; ohne Zeitwert für Mitarbeiter) |
| `PUT /project-devices/:id/rapport` | Rapport-Kennzeichnung der Zuordnung setzen/aufheben `{ rapport: true \| false }` → `{ item }` (übrige Felder unverändert; `hourly_rate` für Mitarbeiter `null`) | angemeldet |
| `GET /lexware/status` | Lexware-Einstellungen (API-Schlüssel nur maskiert), Zähler Adressen (mit/ohne Lexware-Kontakt) und LV-Übergaben | Admin, Bauleiter |
| `PUT /lexware/settings` | Einstellungen speichern `{ lexware: { api_key?, base_url? }, clear_api_key?, company? }` → `{ settings }` (ohne `company` bleiben die gespeicherten Firmendaten unverändert) | Admin |
| `POST /lexware/test` | Verbindung testen (`GET /v1/profile`) und Ergebnis speichern → `{ ok, message, profile? }` | Admin |
| `POST /lexware/sync-contacts` | Kunden-/Lieferanten-Adressen als Lexware-Kontakte anlegen/aktualisieren `{ ids?: number[] }` → `{ total, created, updated, failed, results }` | Admin |
| `GET /lexware/handovers?project_id&limit` | Protokoll der LV-Übergaben (neueste zuerst; inkl. Projekt, Ersteller, Summen und `edit_url` zum Lexware-Entwurf) → `{ handovers }` | Admin, Bauleiter |
| `POST /lexware/lv-invoice` | Projekt-LV als **Rechnungsentwurf** an Lexware Office übergeben `{ project_id, address_id? \| recipient_name/recipient_street/recipient_zip/recipient_city/recipient_country?, issue_date?, service_date?, payment_term_days?, tax_rate?, title?, introduction?, remark? }` → `201 { handover }`; sendet `POST /v1/invoices` ohne `finalize` (Bedarfspositionen ausgenommen, max. 300 Einträge), legt nur das Übergabeprotokoll in `lexware_invoice_handovers` an | Admin, Bauleiter |

Die früheren Endpunkte `/api/inbox` und `/api/invoices` (Posteingang, lokale Rechnungen, XRechnung, Rechnungs-PDF) existieren nicht mehr (404); in Galamanager werden keine Rechnungen geführt.
| `GET /dashboard` | Rollenspezifische Dashboard-Daten: Wochenchart; **Admin**: Kennzahlen inkl. Team/Freigaben/geplanter Einsätze heute, `pipeline` (Statusanzahlen der Kalkulationen), `pending_entries`, `projects`, `recent`, `today_planning`; **Bauleiter**: dieselben operativen Daten inkl. `pending_entries` + `my_planning` (ohne `pipeline`); **Mitarbeiter**: nur eigene Kennzahlen, `my_planning`, `today_planning`, `upcoming_planning`, `recent` (ohne `projects`/`pending_entries`/`pipeline`) | angemeldet |
| `GET /health` | Health-Check | öffentlich |

Konflikte (z. B. zeitlich überlappende Einsätze desselben Mitarbeiters am selben Tag, überlappende Zeiteinträge,
doppelte Feiertage oder Abwesenheiten) liefert die API mit HTTP `409` und einer deutschen Meldung, die im Formular
angezeigt wird. Mehrere Einsätze (Projekte) pro Mitarbeiter und Tag sind erlaubt – nur die Von/Bis-Zeiten dürfen
sich dabei nicht überschneiden (Einsätze ohne Zeiten sind „ganztägig“ und kollidieren nicht).

---

## Datenbank & Zurücksetzen

- Datenbank: `galamanager` – einmalig anlegen, falls noch nicht vorhanden:
  `CREATE DATABASE galamanager;` (z. B. mit `psql`). Die Tabellen erzeugt `initDb()` beim Start automatisch.
- Tabellen: `users`, `projects`, `time_entries`, `planning`, `holidays`, `absences`, `materials`, `lv_headers`, `lv_titles`, `lv_items`, `bautagebuch`, `bautagebuch_notes`, `bautagebuch_reviews`, `project_files`, `delivery_notes`, `delivery_note_items`, `stock_items`, `addresses`, `devices`, `project_devices`, `crews`, `crew_members`, `crew_devices`, `planning_devices`, `weather_cache`, `kalkulationen`, `kalkulation_titles`, `kalkulation_positions`, `kalkulation_components`, `kalkulation_stammdaten`, `kalkulation_stammdaten_positionen`, `kalkulation_stammdaten_position_components`, `kalkulation_arbeitsbereiche`, `kalkulation_documents`, `kalkulation_document_counters`, `kalkulation_preisanfragen`, `kalkulation_preisanfrage_positions`, `kalkulation_preisanfrage_suppliers`, `kalkulation_preisanfrage_offers`, `accounting_settings`, `lexware_invoice_handovers` (Protokoll der LV-Übergaben an Lexware Office); die früheren Tabellen `inbox_documents`, `invoices`, `invoice_items` und `invoice_counters` werden beim Start entfernt, die frühere Eindeutigkeit `(kalkulation_id, doc_type)` in `kalkulation_documents` wird aufgehoben (mehrere Dokumentnummern je Art und Vorkalkulation möglich) (neue Tabellen/Spalten wie `materials.origin`, `materials.stock_item_id`, `materials.price`, `stock_items.price`, `addresses.phone2`, `addresses.mobile`, `addresses.fax`, `addresses.email2`, `addresses.website`, `addresses.lexware_contact_id`, `addresses.lexware_version`, `addresses.lexware_synced_at`, `kalkulationen.project_name`, `kalkulationen.service_name`, `kalkulationen.tender_date`, `kalkulation_positions.price_override`, `delivery_notes.material_id`, `delivery_notes.is_stock`, `planning.crew_id`, `project_devices.booked_on`, `project_devices.hours`, `project_devices.rapport`, `materials.rapport`, `project_files.latitude`, `project_files.longitude`, `project_files.kalkulation_id`, `project_files.kalkulation_doc_type`, `lv_items.unit_price`, `lv_items.total_price`, `lv_items.short_text`, `lv_items.position_type`, `lv_titles.parent_id`, `lv_titles.kind` werden beim Start automatisch nachgerüstet; Demo-Adressen/-Geräte nur bei frischer Datenbank).
- Komplett zurücksetzen und Demo-Daten neu erzeugen:

```sql
DROP SCHEMA public CASCADE;
CREATE SCHEMA public;
```

Danach das Backend neu starten – Schema und Seed werden frisch angelegt.

---

## Nächste Ausbauschritte (über den Kern-MVP hinaus)

- Strategischer Roadmap-Punkt 3 ist umgesetzt: **Lexware-Office-Schnittstelle** (Verbindung, Kontaktsynchronisation und Übergabe des Projekt-Leistungsverzeichnisses als Rechnungsentwurf; Rechnungen, E-Rechnung und GoBD-Ablage in Lexware Office) sowie **mobile PWA für Zeiterfassung, Bautagebuch und Fotos**. Der frühere digitale Posteingang und die lokalen Rechnungen wurden entfernt.
- Umgesetzt: **Mengennachweis mit Formeln, Mengen-Soll/Ist-Vergleich, automatischer OZ-Sortierung und PDF-Ausgabe nach REB 23.003 mit Deckblatt und Ablage in der Bauakte**, **kalkulierte Nachträge (Aufbau wie Kalkulation, Erscheinen bei Beauftragung in den Projektdetails, bearbeitbares Nachtrags-LV mit einheitlichen Spaltenbreiten)**, **LV kopieren und Positionsübernahme aus anderem Projekt-LV**, **Übersicht im Bereich Kalkulation (Angebotsübersicht und Auftragsbestand)**, **Änderungshistorie/Versionierung für LV und Kalkulation** sowie **Geräteverwaltung mit Wartungs-/TÜV-Fristen und Erinnerungen**.
- Bautagebuch um Baustellenberichte erweitern (Fotos und Wetterdokumentation sind umgesetzt)
- Lieferscheine/Bestellungen per KI bzw. OCR auslesen und abgleichen
- Änderungshistorie/Versionierung für die Bauakte (Bauakte mit Dokumentenkategorien ist umgesetzt; Verlauf für LV und Kalkulation ist umgesetzt)
- Erweiterte Nachkalkulation (z. B. Materialverbrauch je LV-Position, Auswertungen je Mitarbeiter/Gerät, Excel-Export)
- Drag-&-Drop in der Einsatzplanung, Benachrichtigungen, Export (PDF/CSV)
