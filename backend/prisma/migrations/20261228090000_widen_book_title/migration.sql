-- Book titles over 255 characters made "add book" fail with a 500.
ALTER TABLE "Book" ALTER COLUMN "title" TYPE VARCHAR(1000);
