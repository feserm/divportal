import type { UiMessages } from '@divportal/contracts';

// The texts of the phenotyping pages (DivPortal ADR-0009). Names and values from the BrAPI server are never in here:
// they are shown as the server gives them, escaped. The section "Explore" is named by brapi.core's catalogue.
export const messages: UiMessages = {
  en: {
    'nav.explore.variables': 'Variables',

    'nav.explore.results': 'Trial results',

    'phenotyping.loading': 'Loading …',

    'phenotyping.trials.title': 'Trial results',
    'phenotyping.trials.lead':
      'Choose a trial to see the results of its studies: one value per unit and variable, their distributions, and the accessions at the top and bottom.',
    'phenotyping.trials.empty': 'The BrAPI server lists no trials.',

    'phenotyping.column.trial': 'Trial',
    'phenotyping.column.program': 'Program',
    'phenotyping.column.studies': 'Studies',
    'phenotyping.column.study': 'Study',
    'phenotyping.column.start': 'Start',
    'phenotyping.column.unit': 'Unit',
    'phenotyping.column.units': 'Units',
    'phenotyping.column.germplasm': 'Germplasm',
    'phenotyping.column.observations': 'Observations',
    'phenotyping.column.calls': 'Requests',
    'phenotyping.column.rank': 'Rank',

    'phenotyping.facet.location': 'Location',
    'phenotyping.facet.season': 'Season',

    'phenotyping.filter.studies': 'Studies',
    'phenotyping.filter.level': 'Observation level',
    'phenotyping.filter.noLevel': 'no level given',
    'phenotyping.filter.rows': 'One row per',
    'phenotyping.filter.rowsUnits': 'unit',
    'phenotyping.filter.rowsGermplasm': 'germplasm (mean of its units)',
    'phenotyping.filter.agg': 'Value of a unit over time',
    'phenotyping.filter.at': 'Day',
    'phenotyping.filter.columns': 'Variables shown: {shown} of {all}',
    'phenotyping.filter.columnsLegend': 'Variables shown as columns',
    'phenotyping.filter.apply': 'Apply',

    'phenotyping.agg.last': 'Latest value',
    'phenotyping.agg.first': 'First value',
    'phenotyping.agg.mean': 'Mean of all values',
    'phenotyping.agg.max': 'Largest value',
    'phenotyping.agg.min': 'Smallest value',
    'phenotyping.agg.at': 'Latest value on or before a day',

    'phenotyping.results.lead':
      '{observations} observations in {studies} studies, read from the BrAPI server.',
    'phenotyping.results.reading':
      'Reading the results from the BrAPI server. A large trial can take a while the first time.',
    'phenotyping.results.caption': 'Results of {trial}',
    'phenotyping.results.empty': 'No unit matches these filters.',
    'phenotyping.results.legend':
      'In brackets: how many values the unit has over time. *: several values at the chosen time (their mean, or the first).',
    'phenotyping.results.differ': 'values differ',
    'phenotyping.results.fellBack':
      'These variables are not numbers, so they show the latest value: {variables}.',
    'phenotyping.results.distributions': 'Distribution of a variable',
    'phenotyping.results.tooLarge':
      'These studies have more results than one view reads (at most {calls} requests and {observations} observations). Choose fewer studies.',
    'phenotyping.results.sizes': 'The size of each study',
    'phenotyping.results.onlyThis': 'Show only this study',
    'phenotyping.results.tooLargeAlone': 'too large on its own',
    'phenotyping.results.invalid': 'This address has filters that this view does not know.',
    'phenotyping.results.reset': 'Show all studies',

    'phenotyping.distribution.lead': '{units} units at the level {level}',
    'phenotyping.distribution.back': 'Back to the results',
    'phenotyping.distribution.by': 'One box per',
    'phenotyping.distribution.n': 'Accessions at the top and bottom',
    'phenotyping.distribution.summary': 'Summary',
    'phenotyping.distribution.quantiles':
      'Quartiles are interpolated as in R, NumPy and spreadsheets (type 7). Each unit counts once, with its value over time as chosen.',
    'phenotyping.distribution.histogram': 'Histogram',
    'phenotyping.distribution.histogramOf': 'Histogram of {variable}',
    'phenotyping.distribution.highlightNote':
      'Outlined bars hold units of the accessions at the top or bottom.',
    'phenotyping.distribution.boxesByStudy': 'Per study',
    'phenotyping.distribution.boxesByLocation': 'Per location',
    'phenotyping.distribution.boxesOf': 'Box plots of {variable}',
    'phenotyping.distribution.extremes': 'Accessions at the top and bottom',
    'phenotyping.distribution.extremesLead':
      'Ranked by the mean of their units (raw values, pooled over the chosen studies, without correcting for the environment).',
    'phenotyping.distribution.ties': '{shown} shown: a tie at place {n}.',
    'phenotyping.distribution.withoutValue': '{count} accessions have no value and are not ranked.',
    'phenotyping.distribution.top': 'Top {n}',
    'phenotyping.distribution.bottom': 'Bottom {n}',
    'phenotyping.distribution.meanOfUnits': 'Mean of units (raw)',
    'phenotyping.distribution.overTime': 'Over time',
    'phenotyping.distribution.overTimeLead':
      'The mean of each day’s observations, per study or location, and for the accessions at the top and bottom.',
    'phenotyping.distribution.overTimeOf': '{variable} over time',
    'phenotyping.distribution.accession': 'accession',
    'phenotyping.distribution.categories': 'Units per value',
    'phenotyping.distribution.categoriesOf': 'Units per value of {variable}',
    'phenotyping.distribution.outsideScale': 'Not in the scale: {values}.',
    'phenotyping.distribution.first': 'First',
    'phenotyping.distribution.last': 'Last',
    'phenotyping.distribution.none':
      'This variable has no distribution to show: its values are text.',

    'phenotyping.stat.n': 'n',
    'phenotyping.stat.missing': 'Missing',
    'phenotyping.stat.notNumeric': 'Not a number',
    'phenotyping.stat.mean': 'Mean',
    'phenotyping.stat.sd': 'SD',
    'phenotyping.stat.min': 'Min',
    'phenotyping.stat.q1': 'Q1',
    'phenotyping.stat.median': 'Median',
    'phenotyping.stat.q3': 'Q3',
    'phenotyping.stat.max': 'Max',

    'phenotyping.traitSummary.title': 'Trait summary',
    'phenotyping.traitSummary.none': 'No observations in this study.',
    'phenotyping.traitSummary.note':
      'Each unit counts once, with its latest value. Statistics for numerical variables only.',
    'phenotyping.traitSummary.open': 'Open the results of this study',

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

    'nav.explore.results': 'Versuchsergebnisse',

    'phenotyping.loading': 'Wird geladen …',

    'phenotyping.trials.title': 'Versuchsergebnisse',
    'phenotyping.trials.lead':
      'Wählen Sie einen Versuch, um die Ergebnisse seiner Studien zu sehen: ein Wert je Einheit und Variable, ihre Verteilungen und die Akzessionen an der Spitze und am Ende.',
    'phenotyping.trials.empty': 'Der BrAPI-Server führt keine Versuche.',

    'phenotyping.column.trial': 'Versuch',
    'phenotyping.column.program': 'Programm',
    'phenotyping.column.studies': 'Studien',
    'phenotyping.column.study': 'Studie',
    'phenotyping.column.start': 'Beginn',
    'phenotyping.column.unit': 'Einheit',
    'phenotyping.column.units': 'Einheiten',
    'phenotyping.column.germplasm': 'Genbankmaterial',
    'phenotyping.column.observations': 'Beobachtungen',
    'phenotyping.column.calls': 'Anfragen',
    'phenotyping.column.rank': 'Rang',

    'phenotyping.facet.location': 'Standort',
    'phenotyping.facet.season': 'Saison',

    'phenotyping.filter.studies': 'Studien',
    'phenotyping.filter.level': 'Beobachtungsebene',
    'phenotyping.filter.noLevel': 'keine Ebene angegeben',
    'phenotyping.filter.rows': 'Eine Zeile je',
    'phenotyping.filter.rowsUnits': 'Einheit',
    'phenotyping.filter.rowsGermplasm': 'Genbankmaterial (Mittel seiner Einheiten)',
    'phenotyping.filter.agg': 'Wert einer Einheit über die Zeit',
    'phenotyping.filter.at': 'Tag',
    'phenotyping.filter.columns': 'Angezeigte Variablen: {shown} von {all}',
    'phenotyping.filter.columnsLegend': 'Als Spalten angezeigte Variablen',
    'phenotyping.filter.apply': 'Anwenden',

    'phenotyping.agg.last': 'Letzter Wert',
    'phenotyping.agg.first': 'Erster Wert',
    'phenotyping.agg.mean': 'Mittel aller Werte',
    'phenotyping.agg.max': 'Größter Wert',
    'phenotyping.agg.min': 'Kleinster Wert',
    'phenotyping.agg.at': 'Letzter Wert bis zu einem Tag',

    'phenotyping.results.lead':
      '{observations} Beobachtungen in {studies} Studien, gelesen vom BrAPI-Server.',
    'phenotyping.results.reading':
      'Die Ergebnisse werden vom BrAPI-Server gelesen. Ein großer Versuch kann beim ersten Mal eine Weile dauern.',
    'phenotyping.results.caption': 'Ergebnisse von {trial}',
    'phenotyping.results.empty': 'Keine Einheit passt zu diesen Filtern.',
    'phenotyping.results.legend':
      'In Klammern: wie viele Werte die Einheit über die Zeit hat. *: mehrere Werte zum gewählten Zeitpunkt (ihr Mittel oder der erste).',
    'phenotyping.results.differ': 'Werte unterscheiden sich',
    'phenotyping.results.fellBack':
      'Diese Variablen sind keine Zahlen und zeigen daher den letzten Wert: {variables}.',
    'phenotyping.results.distributions': 'Verteilung einer Variable',
    'phenotyping.results.tooLarge':
      'Diese Studien haben mehr Ergebnisse, als eine Ansicht liest (höchstens {calls} Anfragen und {observations} Beobachtungen). Wählen Sie weniger Studien.',
    'phenotyping.results.sizes': 'Die Größe jeder Studie',
    'phenotyping.results.onlyThis': 'Nur diese Studie anzeigen',
    'phenotyping.results.tooLargeAlone': 'allein zu groß',
    'phenotyping.results.invalid': 'Diese Adresse enthält Filter, die diese Ansicht nicht kennt.',
    'phenotyping.results.reset': 'Alle Studien anzeigen',

    'phenotyping.distribution.lead': '{units} Einheiten auf der Ebene {level}',
    'phenotyping.distribution.back': 'Zurück zu den Ergebnissen',
    'phenotyping.distribution.by': 'Ein Box-Plot je',
    'phenotyping.distribution.n': 'Akzessionen an der Spitze und am Ende',
    'phenotyping.distribution.summary': 'Zusammenfassung',
    'phenotyping.distribution.quantiles':
      'Quartile werden wie in R, NumPy und Tabellenkalkulationen interpoliert (Typ 7). Jede Einheit zählt einmal, mit ihrem Wert über die Zeit wie gewählt.',
    'phenotyping.distribution.histogram': 'Histogramm',
    'phenotyping.distribution.histogramOf': 'Histogramm von {variable}',
    'phenotyping.distribution.highlightNote':
      'Umrandete Balken enthalten Einheiten der Akzessionen an der Spitze oder am Ende.',
    'phenotyping.distribution.boxesByStudy': 'Je Studie',
    'phenotyping.distribution.boxesByLocation': 'Je Standort',
    'phenotyping.distribution.boxesOf': 'Box-Plots von {variable}',
    'phenotyping.distribution.extremes': 'Akzessionen an der Spitze und am Ende',
    'phenotyping.distribution.extremesLead':
      'Geordnet nach dem Mittel ihrer Einheiten (Rohwerte, über die gewählten Studien zusammengefasst, ohne Korrektur für die Umwelt).',
    'phenotyping.distribution.ties': '{shown} angezeigt: Gleichstand auf Platz {n}.',
    'phenotyping.distribution.withoutValue':
      '{count} Akzessionen haben keinen Wert und sind nicht eingeordnet.',
    'phenotyping.distribution.top': 'Spitze {n}',
    'phenotyping.distribution.bottom': 'Ende {n}',
    'phenotyping.distribution.meanOfUnits': 'Mittel der Einheiten (roh)',
    'phenotyping.distribution.overTime': 'Über die Zeit',
    'phenotyping.distribution.overTimeLead':
      'Das Mittel der Beobachtungen jedes Tages, je Studie oder Standort, und für die Akzessionen an der Spitze und am Ende.',
    'phenotyping.distribution.overTimeOf': '{variable} über die Zeit',
    'phenotyping.distribution.accession': 'Akzession',
    'phenotyping.distribution.categories': 'Einheiten je Wert',
    'phenotyping.distribution.categoriesOf': 'Einheiten je Wert von {variable}',
    'phenotyping.distribution.outsideScale': 'Nicht in der Skala: {values}.',
    'phenotyping.distribution.first': 'Erster',
    'phenotyping.distribution.last': 'Letzter',
    'phenotyping.distribution.none':
      'Diese Variable hat keine Verteilung zum Anzeigen: Ihre Werte sind Text.',

    'phenotyping.stat.n': 'n',
    'phenotyping.stat.missing': 'Fehlend',
    'phenotyping.stat.notNumeric': 'Keine Zahl',
    'phenotyping.stat.mean': 'Mittel',
    'phenotyping.stat.sd': 'SD',
    'phenotyping.stat.min': 'Min',
    'phenotyping.stat.q1': 'Q1',
    'phenotyping.stat.median': 'Median',
    'phenotyping.stat.q3': 'Q3',
    'phenotyping.stat.max': 'Max',

    'phenotyping.traitSummary.title': 'Merkmalsübersicht',
    'phenotyping.traitSummary.none': 'Keine Beobachtungen in dieser Studie.',
    'phenotyping.traitSummary.note':
      'Jede Einheit zählt einmal, mit ihrem letzten Wert. Statistiken nur für numerische Variablen.',
    'phenotyping.traitSummary.open': 'Ergebnisse dieser Studie öffnen',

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
