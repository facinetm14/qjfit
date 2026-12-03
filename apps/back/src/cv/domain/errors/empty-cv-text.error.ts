export class EmptyCvTextError extends Error {
  constructor() {
    super("No readable text was found in this CV.");
    this.name = "EmptyCvTextError";
  }
}
