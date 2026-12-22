import type { UiMessages } from '@divportal/contracts';

// The texts of the germplasm pages (DivPortal ADR-0006). Names and values from the BrAPI server are never in here:
// they are shown as the server gives them, escaped. The section "Explore" is named by brapi.core's catalogue.
export const messages: UiMessages = {
  en: {
    'nav.explore.germplasm': 'Germplasm',

    'germplasm.search.title': 'Germplasm',
    'germplasm.search.lead':
      'Find accessions on the BrAPI server by name, accession number or PUI, or list them by genus, species and crop.',
    'germplasm.search.q': 'Name, accession number or PUI',
    'germplasm.search.exact':
      'The whole value, exactly as the genebank writes it: upper and lower case and spaces count. Parts of a name find nothing.',
    'germplasm.search.submit': 'Search',
    'germplasm.search.clear': 'Clear',
    'germplasm.search.more': 'More fields',
    'germplasm.search.genus': 'Genus',
    'germplasm.search.species': 'Species',
    'germplasm.search.crop': 'Crop',
    'germplasm.search.taxonHint':
      'Each exactly as the server writes it (for example "Hordeum" and "vulgare"; some servers write the species as "Hordeum vulgare").',
    'germplasm.search.list': 'Several names, accession numbers or PUIs',
    'germplasm.search.listHint': 'One per line, at most 100; each matched exactly.',
    'germplasm.search.count.one': '{count} germplasm',
    'germplasm.search.count.other': '{count} germplasm',
    'germplasm.search.pageOnly': 'Page {page}',
    'germplasm.search.pages': 'Pages of the results',
    'germplasm.search.previous': 'Previous',
    'germplasm.search.next': 'Next',
    'germplasm.search.empty':
      'No germplasm matches. Names must match exactly; check upper and lower case.',
    'germplasm.search.none': 'The BrAPI server lists no germplasm.',
    'germplasm.search.truncated':
      'More than 100 germplasm match one of these values; only the first 100 are shown. Refine the search.',

    'germplasm.column.name': 'Name',
    'germplasm.column.accessionNumber': 'Accession number',
    'germplasm.column.pui': 'PUI',
    'germplasm.column.scientificName': 'Scientific name',
    'germplasm.column.crop': 'Crop',
    'germplasm.column.origin': 'Origin',
    'germplasm.column.institute': 'Institute',

    'germplasm.noName': 'The BrAPI server gives no name; this is its identifier.',
    'germplasm.noPui': 'no PUI',

    'germplasm.failure.busy': 'The BrAPI server is busy. Try again in {seconds} seconds.',
    'germplasm.failure.unavailable':
      "The BrAPI server can't be reached right now. Try again later; an administrator finds the cause on the page of the BrAPI server.",
    'germplasm.failure.timeout':
      'The BrAPI server did not answer this search in time. Try a narrower search, or try again.',
    'germplasm.failure.notSupported':
      'This BrAPI server can only search one value per field. Search the values one at a time.',
    'germplasm.failure.invalid': 'This search has values this page does not accept.',
    'germplasm.failure.retry': 'Try again',
  },
  de: {
    'nav.explore.germplasm': 'Genbankmaterial',

    'germplasm.search.title': 'Genbankmaterial',
    'germplasm.search.lead':
      'Akzessionen auf dem BrAPI-Server nach Name, Akzessionsnummer oder PUI finden, oder nach Gattung, Art und Kulturpflanze auflisten.',
    'germplasm.search.q': 'Name, Akzessionsnummer oder PUI',
    'germplasm.search.exact':
      'Der ganze Wert, genau wie die Genbank ihn schreibt: Groß- und Kleinschreibung und Leerzeichen zählen. Teile eines Namens finden nichts.',
    'germplasm.search.submit': 'Suchen',
    'germplasm.search.clear': 'Zurücksetzen',
    'germplasm.search.more': 'Weitere Felder',
    'germplasm.search.genus': 'Gattung',
    'germplasm.search.species': 'Art',
    'germplasm.search.crop': 'Kulturpflanze',
    'germplasm.search.taxonHint':
      'Jeweils genau wie der Server sie schreibt (zum Beispiel „Hordeum“ und „vulgare“; manche Server schreiben die Art als „Hordeum vulgare“).',
    'germplasm.search.list': 'Mehrere Namen, Akzessionsnummern oder PUIs',
    'germplasm.search.listHint': 'Eine pro Zeile, höchstens 100; jede muss genau passen.',
    'germplasm.search.count.one': '{count} Eintrag',
    'germplasm.search.count.other': '{count} Einträge',
    'germplasm.search.pageOnly': 'Seite {page}',
    'germplasm.search.pages': 'Seiten der Ergebnisse',
    'germplasm.search.previous': 'Zurück',
    'germplasm.search.next': 'Weiter',
    'germplasm.search.empty':
      'Kein Eintrag passt. Namen müssen genau passen; Groß- und Kleinschreibung prüfen.',
    'germplasm.search.none': 'Der BrAPI-Server führt kein Genbankmaterial.',
    'germplasm.search.truncated':
      'Mehr als 100 Einträge passen zu einem dieser Werte; nur die ersten 100 werden gezeigt. Die Suche eingrenzen.',

    'germplasm.column.name': 'Name',
    'germplasm.column.accessionNumber': 'Akzessionsnummer',
    'germplasm.column.pui': 'PUI',
    'germplasm.column.scientificName': 'Wissenschaftlicher Name',
    'germplasm.column.crop': 'Kulturpflanze',
    'germplasm.column.origin': 'Herkunft',
    'germplasm.column.institute': 'Institut',

    'germplasm.noName': 'Der BrAPI-Server nennt keinen Namen; dies ist seine Kennung.',
    'germplasm.noPui': 'keine PUI',

    'germplasm.failure.busy':
      'Der BrAPI-Server ist ausgelastet. In {seconds} Sekunden erneut versuchen.',
    'germplasm.failure.unavailable':
      'Der BrAPI-Server ist gerade nicht erreichbar. Später erneut versuchen; die Ursache steht für Administratoren auf der Seite des BrAPI-Servers.',
    'germplasm.failure.timeout':
      'Der BrAPI-Server hat diese Suche nicht rechtzeitig beantwortet. Die Suche eingrenzen oder erneut versuchen.',
    'germplasm.failure.notSupported':
      'Dieser BrAPI-Server kann nur einen Wert pro Feld suchen. Die Werte einzeln suchen.',
    'germplasm.failure.invalid': 'Diese Suche enthält Werte, die diese Seite nicht annimmt.',
    'germplasm.failure.retry': 'Erneut versuchen',
  },
};
