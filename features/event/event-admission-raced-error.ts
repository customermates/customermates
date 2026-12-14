export class EventAdmissionRacedError extends Error {
  constructor() {
    super("Another worker settled the event during its admission");
    this.name = "EventAdmissionRacedError";
  }
}
