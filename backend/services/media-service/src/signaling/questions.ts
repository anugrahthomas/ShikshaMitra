import { randomUUID } from "node:crypto";

interface Question {
  id: string;
  author: string;
  owner: string;
  text: string;
  createdAt: number;
  answer?: string;
  voters: Set<string>;
}

export interface QuestionView {
  id: string;
  author: string;
  text: string;
  createdAt: number;
  answer?: string;
  votes: number;
}

export class QuestionBoard {
  private readonly questions = new Map<string, Question>();

  private view(question: Question): QuestionView {
    const { id, author, text, createdAt, answer, voters } = question;
    return { id, author, text, createdAt, answer, votes: voters.size };
  }

  list(viewer: string) {
    const questions = [...this.questions.values()];
    return {
      questions: questions.map((question) => this.view(question)),
      votedIds: questions.filter((question) => question.voters.has(viewer)).map((question) => question.id),
    };
  }

  ask(owner: string, author: string, input: unknown): QuestionView {
    const text = this.text(input);
    if (this.questions.size >= 150) throw new Error("This room’s question board is full.");
    const owned = [...this.questions.values()].filter((item) => item.owner === owner && !item.answer);
    if (owned.length >= 5) throw new Error("You already have five open questions.");
    const question = { id: randomUUID(), owner, author, text, createdAt: Date.now(), voters: new Set<string>() };
    this.questions.set(question.id, question);
    return this.view(question);
  }

  vote(viewer: string, id: unknown, selected: unknown): QuestionView {
    const question = this.get(id);
    if (typeof selected !== "boolean") throw new Error("Choose a valid vote.");
    if (question.answer) throw new Error("This question has already been answered.");
    if (selected) question.voters.add(viewer);
    else question.voters.delete(viewer);
    return this.view(question);
  }

  answer(id: unknown, input: unknown): QuestionView {
    const question = this.get(id);
    question.answer = this.text(input);
    return this.view(question);
  }

  remove(id: unknown): string {
    const question = this.get(id);
    this.questions.delete(question.id);
    return question.id;
  }

  private get(id: unknown): Question {
    const question = typeof id === "string" ? this.questions.get(id) : undefined;
    if (!question) throw new Error("Question no longer available.");
    return question;
  }

  private text(input: unknown): string {
    const text = typeof input === "string" ? input.trim() : "";
    if (!text || text.length > 600) throw new Error("Enter between 1 and 600 characters.");
    return text;
  }
}
