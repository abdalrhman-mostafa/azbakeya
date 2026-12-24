-- The registration form used to write label = 'Main branch' into a store's first branch. That word
-- was ours, not the seller's: nobody typed it. It is stored text, so a page cannot translate it, and
-- an Arabic shop has been showing an English branch name ever since.
--
-- Clearing it makes the row carry no label at all, and the page renders the default from the
-- dictionary in the visitor's language. Only the exact string we wrote is cleared, so a seller who
-- happens to have typed "Main branch" themselves keeps their own words. The registration form no
-- longer writes a label either, so no new row can carry this.

update auth.bookstore_branches
   set label = null
 where label = 'Main branch';
