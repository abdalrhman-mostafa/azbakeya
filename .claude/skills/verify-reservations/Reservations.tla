---- MODULE Reservations ----
\* A model of the reservation rules in docs/reservations.md, as the SQL in
\* ReservationRepository.cs enforces them: a listing carries at most one live
\* hold, a buyer may hold at most two, and the cap is counted under a row lock
\* on the buyer (select ... from auth.users where id = @buyerId for update).
\*
\* Locked = TRUE models that lock: the count and the insert are one step.
\* Locked = FALSE models the same code with the lock removed, where the count
\* is read first and the insert lands later.
EXTENDS Naturals, FiniteSets, TLC

CONSTANTS Buyers, Listings, Locked

VARIABLES hold, status, seen, inFlight

vars == <<hold, status, seen, inFlight>>

LiveHolds(b) == Cardinality({l \in Listings : hold[l] = b})

Init ==
  /\ hold = [l \in Listings |-> "none"]
  /\ status = [l \in Listings |-> "ACTIVE"]
  /\ seen = [b \in Buyers |-> 0]
  /\ inFlight = {}

\* With the lock: count and insert are atomic.
HoldLocked(b, l) ==
  /\ Locked
  /\ status[l] = "ACTIVE"
  /\ hold[l] = "none"
  /\ LiveHolds(b) < 2
  /\ hold' = [hold EXCEPT ![l] = b]
  /\ UNCHANGED <<status, seen, inFlight>>

\* Without the lock, step one reads the count.
CheckCap(b, l) ==
  /\ ~Locked
  /\ status[l] = "ACTIVE"
  /\ hold[l] = "none"
  /\ LiveHolds(b) < 2
  /\ seen' = [seen EXCEPT ![b] = LiveHolds(b)]
  /\ inFlight' = inFlight \cup {<<b, l>>}
  /\ UNCHANGED <<hold, status>>

\* Step two inserts, deciding on the count it read, not the count now.
InsertHold(b, l) ==
  /\ ~Locked
  /\ <<b, l>> \in inFlight
  /\ status[l] = "ACTIVE"
  /\ hold[l] = "none"
  /\ seen[b] < 2
  /\ hold' = [hold EXCEPT ![l] = b]
  /\ inFlight' = inFlight \ {<<b, l>>}
  /\ UNCHANGED <<status, seen>>

Release(b, l) ==
  /\ hold[l] = b
  /\ hold' = [hold EXCEPT ![l] = "none"]
  /\ UNCHANGED <<status, seen, inFlight>>

Expire(l) ==
  /\ hold[l] # "none"
  /\ hold' = [hold EXCEPT ![l] = "none"]
  /\ UNCHANGED <<status, seen, inFlight>>

Confirm(b, l) ==
  /\ hold[l] = b
  /\ hold' = [hold EXCEPT ![l] = "none"]
  /\ status' = [status EXCEPT ![l] = "SOLD"]
  /\ UNCHANGED <<seen, inFlight>>

SellDirectly(l) ==
  /\ status[l] = "ACTIVE"
  /\ status' = [status EXCEPT ![l] = "SOLD"]
  /\ UNCHANGED <<hold, seen, inFlight>>

\* A shelf where every book is sold has nothing left to do. Without a step out, TLC calls that a
\* deadlock and every chart of the model carries it as a second bug.
Done ==
  /\ \A l \in Listings : status[l] = "SOLD"
  /\ UNCHANGED vars

Next ==
  \/ Done
  \/ \E b \in Buyers, l \in Listings : HoldLocked(b, l)
  \/ \E b \in Buyers, l \in Listings : CheckCap(b, l)
  \/ \E b \in Buyers, l \in Listings : InsertHold(b, l)
  \/ \E b \in Buyers, l \in Listings : Release(b, l)
  \/ \E l \in Listings : Expire(l)
  \/ \E b \in Buyers, l \in Listings : Confirm(b, l)
  \/ \E l \in Listings : SellDirectly(l)

Spec == Init /\ [][Next]_vars

\* Rule 6: one account holds at most two live reservations.
NoBuyerOverTwo == \A b \in Buyers : LiveHolds(b) <= 2

\* Rule 5 and the one-live-hold rule together: a book is never held by two people.
OneHolderPerListing == \A l \in Listings : \A b1, b2 \in Buyers : (hold[l] = b1 /\ hold[l] = b2) => b1 = b2

====
