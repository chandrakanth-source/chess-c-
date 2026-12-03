#include "../AI/ChessAI.h"
#include "../AI/Evaluation.h"
#include "../Engine/GameState.h"
#include <algorithm>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>
static PieceType parsePromo(const std::string& p)
{
    if(p=="r"||p=="R")return PieceType::ROOK;
    if(p=="b"||p=="B")return PieceType::BISHOP;
    if(p=="n"||p=="N")return PieceType::KNIGHT;
    return PieceType::QUEEN;
}
static std::string promoChar(PieceType t)
{
    switch(t)
    {
    case PieceType::ROOK:return "r";
    case PieceType::BISHOP:return "b";
    case PieceType::KNIGHT:return "n";
    default:return "q";
    }
}
static std::string moveTypeStr(MoveType t)
{
    switch(t)
    {
    case MoveType::CASTLING:return "CASTLING";
    case MoveType::EN_PASSANT:return "EN_PASSANT";
    case MoveType::PROMOTION:return "PROMOTION";
    default:return "NORMAL";
    }
}
static std::string resultStr(GameResult r)
{
    switch(r)
    {
    case GameResult::WHITE_WINS:return "WHITE_WINS";
    case GameResult::BLACK_WINS:return "BLACK_WINS";
    case GameResult::DRAW:return "DRAW";
    default:return "ONGOING";
    }
}
static void printStateJson(const GameState& game,const std::vector<std::string>& appliedPromos,const std::string& aiFrom="",const std::string& aiTo="")
{
    const Position& pos=game.getPosition();
    std::vector<Move> legal=game.getLegalMoves();
    const std::vector<Move>& hist=game.getMoveHistory();
    std::cout<<"{\"ok\":true,\"board\":[";
    for(int row=7;row>=0;row--)
    {
        std::cout<<"\"";
        for(int col=0;col<8;col++)
        {
            std::cout<<pos.getPiece(row,col).getSymbol();
        }
        std::cout<<"\"";
        if(row>0)std::cout<<",";
    }
    std::cout<<"],\"sideToMove\":\""<<(game.getSideToMove()==Color::WHITE?"WHITE":"BLACK")<<"\"";
    std::cout<<",\"inCheck\":"<<(game.isCheck()?"true":"false");
    std::cout<<",\"checkmate\":"<<(game.isCheckmate()?"true":"false");
    std::cout<<",\"stalemate\":"<<(game.isStalemate()?"true":"false");
    std::cout<<",\"gameOver\":"<<(game.isGameOver()||game.isFiftyMoveDraw()?"true":"false");
    std::cout<<",\"result\":\""<<resultStr(game.getGameResult())<<"\"";
    std::cout<<",\"evaluation\":"<<Evaluation::evaluate(pos);
    std::cout<<",\"moveCount\":"<<game.getMoveCount();
    std::cout<<",\"captureCount\":"<<game.getCaptureCount();
    std::cout<<",\"halfmoveClock\":"<<game.getHalfmoveClock();
    std::cout<<",\"legalMoves\":[";
    for(size_t i=0;i<legal.size();i++)
    {
        const Move& m=legal[i];
        bool isPromo=m.getMovedPiece().getType()==PieceType::PAWN&&(m.getTo()[1]=='8'||m.getTo()[1]=='1');
        std::cout<<"{\"from\":\""<<m.getFrom()<<"\",\"to\":\""<<m.getTo()<<"\",\"capture\":"<<(m.isCapture()?"true":"false")<<",\"castling\":"<<(m.getMoveType()==MoveType::CASTLING?"true":"false")<<",\"promotion\":"<<(isPromo?"true":"false")<<"}";
        if(i+1<legal.size())std::cout<<",";
    }
    std::cout<<"],\"history\":[";
    for(size_t i=0;i<hist.size();i++)
    {
        const Move& m=hist[i];
        std::string pc(1,m.getMovedPiece().getSymbol());
        std::string cap(1,m.getCapturedPiece().getSymbol());
        std::string pr=(i<appliedPromos.size())?appliedPromos[i]:promoChar(m.getPromotionPiece());
        std::cout<<"{\"from\":\""<<m.getFrom()<<"\",\"to\":\""<<m.getTo()<<"\",\"piece\":\""<<pc<<"\",\"captured\":\""<<cap<<"\",\"type\":\""<<moveTypeStr(m.getMoveType())<<"\",\"promotion\":\""<<pr<<"\"}";
        if(i+1<hist.size())std::cout<<",";
    }
    std::cout<<"]";
    if(!aiFrom.empty()&&!aiTo.empty())
    {
        std::cout<<",\"aiMove\":{\"from\":\""<<aiFrom<<"\",\"to\":\""<<aiTo<<"\"}";
    }
    std::cout<<"}\n";
}
int main()
{
    std::string cmd;
    if(!std::getline(std::cin,cmd))
    {
        std::cout<<"{\"ok\":false,\"error\":\"Missing command\"}\n";
        return 1;
    }
    std::string argLine;
    if(cmd=="move"||cmd=="ai")
    {
        if(!std::getline(std::cin,argLine))
        {
            std::cout<<"{\"ok\":false,\"error\":\"Missing arguments\"}\n";
            return 1;
        }
    }
    GameState game;
    std::vector<std::string> appliedPromos;
    std::string line;
    while(std::getline(std::cin,line))
    {
        if(line.empty())continue;
        std::istringstream iss(line);
        std::string from,to,promo;
        if(!(iss>>from>>to))continue;
        iss>>promo;
        if(!game.playMove(from,to,parsePromo(promo)))
        {
            std::cout<<"{\"ok\":false,\"error\":\"Invalid history move: "<<from<<"->"<<to<<"\"}\n";
            return 0;
        }
        appliedPromos.push_back(promo.empty()?"q":promo);
    }
    if(cmd=="state")
    {
        printStateJson(game,appliedPromos);
        return 0;
    }
    if(cmd=="move")
    {
        std::istringstream iss(argLine);
        std::string from,to,promo;
        if(!(iss>>from>>to))
        {
            std::cout<<"{\"ok\":false,\"error\":\"Invalid move payload\"}\n";
            return 0;
        }
        iss>>promo;
        if(!game.playMove(from,to,parsePromo(promo)))
        {
            std::cout<<"{\"ok\":false,\"error\":\"Illegal move\"}\n";
            return 0;
        }
        appliedPromos.push_back(promo.empty()?"q":promo);
        printStateJson(game,appliedPromos);
        return 0;
    }
    if(cmd=="ai")
    {
        if(game.isGameOver()||game.isFiftyMoveDraw())
        {
            std::cout<<"{\"ok\":false,\"error\":\"Game is already over\"}\n";
            return 0;
        }
        int depth=1;
        try
        {
            depth=std::stoi(argLine);
        }
        catch(...)
        {
            depth=1;
        }
        depth=std::max(1,std::min(3,depth));
        ChessAI ai(depth);
        Move best=ai.chooseMove(game);
        if(best.getFrom().empty()||best.getTo().empty())
        {
            std::cout<<"{\"ok\":false,\"error\":\"No legal moves available\"}\n";
            return 0;
        }
        if(!game.playMove(best.getFrom(),best.getTo(),PieceType::QUEEN))
        {
            std::cout<<"{\"ok\":false,\"error\":\"AI produced illegal move\"}\n";
            return 0;
        }
        appliedPromos.push_back("q");
        printStateJson(game,appliedPromos,best.getFrom(),best.getTo());
        return 0;
    }
    std::cout<<"{\"ok\":false,\"error\":\"Unknown command\"}\n";
    return 0;
}
