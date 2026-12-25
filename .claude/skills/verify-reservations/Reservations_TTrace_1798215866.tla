---- MODULE Reservations_TTrace_1798215866 ----
EXTENDS Sequences, TLCExt, Toolbox, Reservations_TEConstants, Reservations, Naturals, TLC

_expression ==
    LET Reservations_TEExpression == INSTANCE Reservations_TEExpression
    IN Reservations_TEExpression!expression
----

_trace ==
    LET Reservations_TETrace == INSTANCE Reservations_TETrace
    IN Reservations_TETrace!trace
----

_inv ==
    ~(
        TLCGet("level") = Len(_TETrace)
        /\
        inFlight = ({})
        /\
        seen = ((b1 :> 0))
        /\
        status = ((l1 :> "ACTIVE" @@ l2 :> "ACTIVE" @@ l3 :> "ACTIVE"))
        /\
        hold = ((l1 :> b1 @@ l2 :> b1 @@ l3 :> b1))
    )
----

_init ==
    /\ inFlight = _TETrace[1].inFlight
    /\ seen = _TETrace[1].seen
    /\ status = _TETrace[1].status
    /\ hold = _TETrace[1].hold
----

_next ==
    /\ \E i,j \in DOMAIN _TETrace:
        /\ \/ /\ j = i + 1
              /\ i = TLCGet("level")
        /\ inFlight  = _TETrace[i].inFlight
        /\ inFlight' = _TETrace[j].inFlight
        /\ seen  = _TETrace[i].seen
        /\ seen' = _TETrace[j].seen
        /\ status  = _TETrace[i].status
        /\ status' = _TETrace[j].status
        /\ hold  = _TETrace[i].hold
        /\ hold' = _TETrace[j].hold

\* Uncomment the ASSUME below to write the states of the error trace
\* to the given file in Json format. Note that you can pass any tuple
\* to `JsonSerialize`. For example, a sub-sequence of _TETrace.
    \* ASSUME
    \*     LET J == INSTANCE Json
    \*         IN J!JsonSerialize("Reservations_TTrace_1798215866.json", _TETrace)

=============================================================================

 Note that you can extract this module `Reservations_TEExpression`
  to a dedicated file to reuse `expression` (the module in the 
  dedicated `Reservations_TEExpression.tla` file takes precedence 
  over the module `Reservations_TEExpression` below).

---- MODULE Reservations_TEExpression ----
EXTENDS Sequences, TLCExt, Toolbox, Reservations_TEConstants, Reservations, Naturals, TLC

expression == 
    [
        \* To hide variables of the `Reservations` spec from the error trace,
        \* remove the variables below.  The trace will be written in the order
        \* of the fields of this record.
        inFlight |-> inFlight
        ,seen |-> seen
        ,status |-> status
        ,hold |-> hold
        
        \* Put additional constant-, state-, and action-level expressions here:
        \* ,_stateNumber |-> _TEPosition
        \* ,_inFlightUnchanged |-> inFlight = inFlight'
        
        \* Format the `inFlight` variable as Json value.
        \* ,_inFlightJson |->
        \*     LET J == INSTANCE Json
        \*     IN J!ToJson(inFlight)
        
        \* Lastly, you may build expressions over arbitrary sets of states by
        \* leveraging the _TETrace operator.  For example, this is how to
        \* count the number of times a spec variable changed up to the current
        \* state in the trace.
        \* ,_inFlightModCount |->
        \*     LET F[s \in DOMAIN _TETrace] ==
        \*         IF s = 1 THEN 0
        \*         ELSE IF _TETrace[s].inFlight # _TETrace[s-1].inFlight
        \*             THEN 1 + F[s-1] ELSE F[s-1]
        \*     IN F[_TEPosition - 1]
    ]

=============================================================================



Parsing and semantic processing can take forever if the trace below is long.
 In this case, it is advised to uncomment the module below to deserialize the
 trace from a generated binary file.

\*
\*---- MODULE Reservations_TETrace ----
\*EXTENDS IOUtils, Reservations_TEConstants, Reservations, TLC
\*
\*trace == IODeserialize("Reservations_TTrace_1798215866.bin", TRUE)
\*
\*=============================================================================
\*

---- MODULE Reservations_TETrace ----
EXTENDS Reservations_TEConstants, Reservations, TLC

trace == 
    <<
    ([inFlight |-> {},seen |-> (b1 :> 0),status |-> (l1 :> "ACTIVE" @@ l2 :> "ACTIVE" @@ l3 :> "ACTIVE"),hold |-> (l1 :> "none" @@ l2 :> "none" @@ l3 :> "none")]),
    ([inFlight |-> {<<b1, l1>>},seen |-> (b1 :> 0),status |-> (l1 :> "ACTIVE" @@ l2 :> "ACTIVE" @@ l3 :> "ACTIVE"),hold |-> (l1 :> "none" @@ l2 :> "none" @@ l3 :> "none")]),
    ([inFlight |-> {<<b1, l1>>, <<b1, l2>>},seen |-> (b1 :> 0),status |-> (l1 :> "ACTIVE" @@ l2 :> "ACTIVE" @@ l3 :> "ACTIVE"),hold |-> (l1 :> "none" @@ l2 :> "none" @@ l3 :> "none")]),
    ([inFlight |-> {<<b1, l1>>, <<b1, l2>>, <<b1, l3>>},seen |-> (b1 :> 0),status |-> (l1 :> "ACTIVE" @@ l2 :> "ACTIVE" @@ l3 :> "ACTIVE"),hold |-> (l1 :> "none" @@ l2 :> "none" @@ l3 :> "none")]),
    ([inFlight |-> {<<b1, l2>>, <<b1, l3>>},seen |-> (b1 :> 0),status |-> (l1 :> "ACTIVE" @@ l2 :> "ACTIVE" @@ l3 :> "ACTIVE"),hold |-> (l1 :> b1 @@ l2 :> "none" @@ l3 :> "none")]),
    ([inFlight |-> {<<b1, l3>>},seen |-> (b1 :> 0),status |-> (l1 :> "ACTIVE" @@ l2 :> "ACTIVE" @@ l3 :> "ACTIVE"),hold |-> (l1 :> b1 @@ l2 :> b1 @@ l3 :> "none")]),
    ([inFlight |-> {},seen |-> (b1 :> 0),status |-> (l1 :> "ACTIVE" @@ l2 :> "ACTIVE" @@ l3 :> "ACTIVE"),hold |-> (l1 :> b1 @@ l2 :> b1 @@ l3 :> b1)])
    >>
----


=============================================================================

---- MODULE Reservations_TEConstants ----
EXTENDS Reservations

CONSTANTS b1, l1, l2, l3

=============================================================================

---- CONFIG Reservations_TTrace_1798215866 ----
CONSTANTS
    Buyers = { b1 }
    Listings = { l1 , l2 , l3 }
    Locked = FALSE
    b1 = b1
    l1 = l1
    l3 = l3
    l2 = l2

INVARIANT
    _inv

CHECK_DEADLOCK
    \* CHECK_DEADLOCK off because of PROPERTY or INVARIANT above.
    FALSE

INIT
    _init

NEXT
    _next

CONSTANT
    _TETrace <- _trace

ALIAS
    _expression
=============================================================================
\* Generated on Fri Dec 25 18:24:27 EET 2026