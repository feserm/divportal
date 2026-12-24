import type { UiMessages } from '@divportal/contracts';

// The texts of the phenotyping pages (DivPortal ADR-0009). Names and values from the BrAPI server are never in here:
// they are shown as the server gives them, escaped. The section "Explore" is named by brapi.core's catalogue.
export const messages: UiMessages = {
  en: {
    'nav.explore.variables': 'Variables',

    'phenotyping.variables.title': 'Variables',
    'phenotyping.variables.lead':
      'The observation variables of the BrAPI server: what was measured, how, and on which scale.',
    'phenotyping.variables.empty': 'No variable matches.',

    'phenotyping.facet.dataType': 'Data type',
    'phenotyping.facet.traitClass': 'Trait class',
    'phenotyping.facet.crop': 'Crop',

    'phenotyping.column.variable': 'Variable',
    'phenotyping.column.trait': 'Trait',
    'phenotyping.column.method': 'Method',
    'phenotyping.column.scale': 'Scale',
    'phenotyping.column.dataType': 'Data type',

    'phenotyping.variable.title': 'Variable',
    'phenotyping.variable.facts': 'About this variable',
    'phenotyping.variable.pui': 'PUI',
    'phenotyping.variable.synonyms': 'Synonyms',
    'phenotyping.variable.growthStage': 'Growth stage',
    'phenotyping.variable.contextOfUse': 'Context of use',
    'phenotyping.variable.institution': 'Institution',
    'phenotyping.variable.scientist': 'Scientist',
    'phenotyping.variable.status': 'Status',
    'phenotyping.variable.documentation': 'Documentation',
    'phenotyping.variable.ontology': 'Ontology',
    'phenotyping.variable.name': 'Name',
    'phenotyping.variable.description': 'Description',
    'phenotyping.variable.entity': 'Entity',
    'phenotyping.variable.attribute': 'Attribute',
    'phenotyping.variable.abbreviations': 'Abbreviations',
    'phenotyping.variable.methodClass': 'Method class',
    'phenotyping.variable.formula': 'Formula',
    'phenotyping.variable.reference': 'Reference',
    'phenotyping.variable.units': 'Units',
    'phenotyping.variable.decimalPlaces': 'Decimal places',
    'phenotyping.variable.range': 'Valid range',
    'phenotyping.variable.categories': 'Categories of the scale, in its order',
    'phenotyping.variable.value': 'Value',
    'phenotyping.variable.label': 'Label',

    'phenotyping.failure.busy': 'The BrAPI server is busy. Try again in {seconds} seconds.',
    'phenotyping.failure.unavailable':
      "The BrAPI server can't be reached right now. Try again later; an administrator finds the cause on the page of the BrAPI server.",
    'phenotyping.failure.tooLarge':
      'The BrAPI server has more variables than this instance lists. An administrator can raise the limit in the settings.',
    'phenotyping.failure.invalid': 'This address has filters that this list does not know.',
    'phenotyping.failure.retry': 'Try again',
    'phenotyping.failure.reset': 'Show the whole list',

    'phenotyping.external': '(opens another site)',
  },
  de: {
    'nav.explore.variables': 'Variablen',

    'phenotyping.variables.title': 'Variablen',
    'phenotyping.variables.lead':
      'Die Beobachtungsvariablen des BrAPI-Servers: was gemessen wurde, wie und auf welcher Skala.',
    'phenotyping.variables.empty': 'Keine Variable passt.',

    'phenotyping.facet.dataType': 'Datentyp',
    'phenotyping.facet.traitClass': 'Merkmalsklasse',
    'phenotyping.facet.crop': 'Kulturart',

    'phenotyping.column.variable': 'Variable',
    'phenotyping.column.trait': 'Merkmal',
    'phenotyping.column.method': 'Methode',
    'phenotyping.column.scale': 'Skala',
    'phenotyping.column.dataType': 'Datentyp',

    'phenotyping.variable.title': 'Variable',
    'phenotyping.variable.facts': 'Über diese Variable',
    'phenotyping.variable.pui': 'PUI',
    'phenotyping.variable.synonyms': 'Synonyme',
    'phenotyping.variable.growthStage': 'Entwicklungsstadium',
    'phenotyping.variable.contextOfUse': 'Verwendungszweck',
    'phenotyping.variable.institution': 'Einrichtung',
    'phenotyping.variable.scientist': 'Wissenschaftler*in',
    'phenotyping.variable.status': 'Status',
    'phenotyping.variable.documentation': 'Dokumentation',
    'phenotyping.variable.ontology': 'Ontologie',
    'phenotyping.variable.name': 'Name',
    'phenotyping.variable.description': 'Beschreibung',
    'phenotyping.variable.entity': 'Entität',
    'phenotyping.variable.attribute': 'Attribut',
    'phenotyping.variable.abbreviations': 'Abkürzungen',
    'phenotyping.variable.methodClass': 'Methodenklasse',
    'phenotyping.variable.formula': 'Formel',
    'phenotyping.variable.reference': 'Literatur',
    'phenotyping.variable.units': 'Einheit',
    'phenotyping.variable.decimalPlaces': 'Nachkommastellen',
    'phenotyping.variable.range': 'Gültiger Bereich',
    'phenotyping.variable.categories': 'Kategorien der Skala, in ihrer Reihenfolge',
    'phenotyping.variable.value': 'Wert',
    'phenotyping.variable.label': 'Bezeichnung',

    'phenotyping.failure.busy':
      'Der BrAPI-Server ist ausgelastet. Versuchen Sie es in {seconds} Sekunden erneut.',
    'phenotyping.failure.unavailable':
      'Der BrAPI-Server ist gerade nicht erreichbar. Versuchen Sie es später erneut; die Ursache sehen Administratoren auf der Seite des BrAPI-Servers.',
    'phenotyping.failure.tooLarge':
      'Der BrAPI-Server hat mehr Variablen, als diese Instanz auflistet. Administratoren können die Grenze in den Einstellungen erhöhen.',
    'phenotyping.failure.invalid': 'Diese Adresse enthält Filter, die diese Liste nicht kennt.',
    'phenotyping.failure.retry': 'Erneut versuchen',
    'phenotyping.failure.reset': 'Ganze Liste anzeigen',

    'phenotyping.external': '(öffnet eine andere Website)',
  },
};
