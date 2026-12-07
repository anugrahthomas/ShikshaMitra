# Design and implementation

The new sections use the existing layout and shared button, field, and card styles. The caption example uses fixed sample sentences so visitors can try the language controls without connecting to a live class. The FAQ uses native expandable elements.

The page reads the saved theme in the document head. The toggle applies the choice to the root element and saves it when browser storage is available. Device preference changes apply until the visitor chooses a theme. Theme-specific colors are defined through the existing semantic CSS variables. All classroom links use the app’s current single-institution routes.
