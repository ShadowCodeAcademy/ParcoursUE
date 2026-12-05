import { getDb, students } from "./mongo.js";
import { run } from "./neo4j.js";

/**
 * Initialisation du schema physique : validateurs JSON, index et contraintes.
 * E11 : l'authentification est portee par les moteurs (keyfile Mongo, mot de
 * passe Neo4j) ; ce module ne gere que la structure.
 */

export const STUDENTS_VALIDATOR = {
  $jsonSchema: {
    bsonType: "object",
    required: ["matricule", "nom", "prenom", "filiere", "promotion", "semestres", "version"],
    properties: {
      matricule: { bsonType: "string", description: "identifiant unique de l'etudiant" },
      nom: { bsonType: "string" },
      prenom: { bsonType: "string" },
      filiere: { enum: ["GL", "INFO", "GC", "GE", "GM", "GQ"] },
      promotion: { bsonType: "string" },
      niveau: { bsonType: ["int", "double"] },
      version: { bsonType: ["int", "double"], minimum: 1 },
      moyenneGenerale: { bsonType: ["double", "int", "null"] },
      creditsValides: { bsonType: ["int", "double"] },
      semestres: {
        bsonType: "array",
        minItems: 1,
        items: {
          bsonType: "object",
          required: ["code", "ues"],
          properties: {
            code: { enum: ["S1", "S2", "S3", "S4", "S5", "S6"] },
            annee: { bsonType: "string" },
            ues: {
              bsonType: "array",
              items: {
                bsonType: "object",
                required: ["code", "note", "credits"],
                properties: {
                  code: { bsonType: "string" },
                  note: { bsonType: ["double", "int"], minimum: 0, maximum: 20 },
                  credits: { bsonType: ["int", "double"] },
                  valide: { bsonType: "bool" },
                  evaluations: { bsonType: "array" },
                },
              },
            },
          },
        },
      },
    },
  },
};

export async function ensureMongoSchema(db = getDb()) {
  const existing = await db.listCollections({ name: "students" }).toArray();
  if (existing.length === 0) {
    await db.createCollection("students", {
      validator: STUDENTS_VALIDATOR,
      validationLevel: "strict",
      validationAction: "error",
    });
  } else {
    await db.command({ collMod: "students", validator: STUDENTS_VALIDATOR, validationLevel: "strict" });
  }

  // Index "metier" : identifiant, cohorte, et deux index multikey utiles aux
  // requetes portant sur l'imbrication des notes (E2, E8).
  await students().createIndex({ matricule: 1 }, { unique: true, name: "uniq_matricule" });
  await students().createIndex({ filiere: 1, promotion: 1 }, { name: "filiere_promotion" });
  await students().createIndex({ moyenneGenerale: 1 }, { name: "moyenne_generale" });
  await students().createIndex({ "semestres.ues.code": 1 }, { name: "ue_code" });
  await students().createIndex({ nom: 1, prenom: 1 }, { name: "nom_prenom" });

  await db.collection("audit_logs").createIndex({ at: -1 }, { name: "audit_at" });
  await db.collection("audit_logs").createIndex({ matricule: 1, at: -1 }, { name: "audit_matricule" });

  console.log("[schema] validateurs et index MongoDB prets");
}

export async function ensureNeo4jSchema() {
  const statements = [
    "CREATE CONSTRAINT ue_code IF NOT EXISTS FOR (u:UE) REQUIRE u.code IS UNIQUE",
    "CREATE CONSTRAINT filiere_code IF NOT EXISTS FOR (f:Filiere) REQUIRE f.code IS UNIQUE",
    "CREATE CONSTRAINT etudiant_matricule IF NOT EXISTS FOR (e:Etudiant) REQUIRE e.matricule IS UNIQUE",
    "CREATE INDEX ue_semestre IF NOT EXISTS FOR (u:UE) ON (u.semestre)",
    "CREATE INDEX etudiant_promotion IF NOT EXISTS FOR (e:Etudiant) ON (e.promotion)",
  ];
  for (const statement of statements) {
    await run(statement);
  }
  console.log("[schema] contraintes et index Neo4j prets");
}

export async function ensureSchema() {
  await ensureMongoSchema();
  await ensureNeo4jSchema();
}
