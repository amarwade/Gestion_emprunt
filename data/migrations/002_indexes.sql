CREATE INDEX IF NOT EXISTS idx_students_student_id ON students(student_id);
CREATE INDEX IF NOT EXISTS idx_loans_student_id ON loans(student_id);
CREATE INDEX IF NOT EXISTS idx_loans_pc_id ON loans(pc_id);
CREATE INDEX IF NOT EXISTS idx_loans_statut ON loans(statut);
