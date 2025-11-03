-- Enable RLS on inventory_arrivals table
ALTER TABLE inventory_arrivals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow all operations for authenticated users"
ON inventory_arrivals
FOR ALL
TO authenticated
USING (auth.uid() IS NOT NULL)
WITH CHECK (auth.uid() IS NOT NULL);
